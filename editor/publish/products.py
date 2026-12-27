"""Turn a freshly staged CLI package into relocatable distribution archives."""
import hashlib
import json
from pathlib import Path
import re
import tarfile
import zipfile


TARGETS = ("web", "windows", "linux", "linux-live", "all", "video", "doctor", "check")
VIDEO = {"format": ("mp4", "webm"), "width": (320, 640, 960, 1280, 1920),
         "quality": ("live", "photo"), "backend": ("cpu", "auto"),
         "fps": (24, 25, 30, 50, 60), "hud": (False, True)}


def options(data, tapes):
    if not isinstance(data, dict) or data.get("target") not in TARGETS:
        raise ValueError("Unknown build target")
    fields = set(data) - {"target"}
    if data["target"] == "check" and fields == {"platform"}:
        if data["platform"] not in ("web", "windows", "linux", "linux-live", "all"):
            raise ValueError("Unknown check platform")
        return ["--target", data["platform"]]
    if data["target"] != "video":
        if fields:
            raise ValueError("Unexpected build option")
        return []
    if fields != {*VIDEO, "frames", "tape"}:
        raise ValueError("Expected the full video settings")
    for key, choices in VIDEO.items():
        if type(data[key]) is not type(choices[0]) or data[key] not in choices:
            raise ValueError("Invalid video setting " + key)
    frames, tape = data["frames"], data["tape"]
    if type(frames) is not int or not (1 <= frames <= 36000):
        raise ValueError("Expected 1 to 36000 frames")
    if type(tape) is not int or not (-1 <= tape < len(tapes)):
        raise ValueError("Unknown replay")
    width = data["width"]
    args = ["--", "--width", str(width), "--height", str(width * 9 // 16),
            "--fps", str(data["fps"]), "--frames", str(frames), "--quality", data["quality"],
            "--backend", data["backend"], "--tone", "filmic", "--layout", "stereo"]
    if not data["hud"]:
        args.append("--no-hud")
    if tape >= 0:
        args += ["--replay", str(tapes[tape])]
    return args


def filename(name):
    clean = re.sub(r"[^\w.-]+", "-", name).strip("-.")[:60].rstrip(".")
    if not clean or re.fullmatch(r"(con|prn|aux|nul|com\d|lpt\d)(\..*)?", clean, re.I):
        return "Game"
    return clean


def contents(folder, check):
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Expected a regular game package")
    for source in sorted(folder.rglob("*")):
        check()
        if source.is_symlink():
            raise ValueError(f"Unexpected link in build output {source.name}")
        if source.is_file():
            yield source, source.relative_to(folder)


def compress(folder, out, name, target, check):
    if target in ("linux", "linux-live"):
        path = out / f"{name}-{target}-x86_64.tar.gz"
        with tarfile.open(path, mode="x:gz", compresslevel=5) as archive:
            for source, relative in contents(folder, check):
                archive.add(source, arcname=str(Path(name) / relative), recursive=False)
    else:
        suffix = "windows-x86_64" if target == "windows" else "web"
        path = out / f"{name}-{suffix}.zip"
        with zipfile.ZipFile(path, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=5,
                             strict_timestamps=False) as archive:
            for source, relative in contents(folder, check):
                # index.html stays at the root for static hosting.
                archive.write(source, relative if target == "web" else Path(name) / relative)


def artifacts(out, check):
    files = []
    checksums = []
    for item in sorted(out.iterdir()):
        if item.is_symlink() or not item.is_file():
            raise ValueError("Unexpected build artifact")
        h = hashlib.sha256()
        with item.open("rb") as source:
            for block in iter(lambda: source.read(1048576), b""):
                check()
                h.update(block)
        checksums.append(h.hexdigest() + "  " + item.name + "\n")
        files.append({"name": item.name, "bytes": item.stat().st_size, "sha256": h.hexdigest()})
    if not files:
        raise ValueError("Build produced no files")
    (out / "SHA256SUMS.txt").write_text("".join(checksums), encoding="utf8")
    return files


def history(folder):
    releases = []
    if not folder.is_dir() or folder.is_symlink():
        return releases
    for entry in sorted(folder.iterdir(), reverse=True):
        if entry.is_symlink() or not re.fullmatch(r"\d{8}-\d{6}-[a-f0-9]{8}", entry.name):
            continue
        try:
            meta = entry / "release.json"
            if meta.is_symlink() or meta.stat().st_size > 65536:
                continue
            row = json.loads(meta.read_text(encoding="utf8"))
            if (row["id"] != entry.name or row["target"] not in TARGETS
                    or not isinstance(row["created"], str)
                    or not re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}", row["created"])):
                continue
            if not isinstance(row["files"], list) or not row["files"]:
                continue
            if all(valid_file(entry, item) for item in row["files"]):
                releases.append(row)
        except (KeyError, TypeError, OSError, ValueError, RecursionError):
            continue
        if len(releases) >= 20:
            break
    return releases


def valid_file(folder, record):
    name = record["name"]
    if not isinstance(name, str) or Path(name).name != name or not re.fullmatch(
            r"[\w.-]+\.(html|mp4|webm|tar[.]gz|zip)", name):
        return False
    f = folder / name
    return (f.is_file() and not f.is_symlink() and f.stat().st_size == record["bytes"]
            and re.fullmatch(r"[a-f0-9]{64}", record["sha256"]))
