"""Turn a freshly staged CLI package into relocatable distribution archives."""
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile


TARGETS = ("preview", "web", "windows", "linux", "linux-live", "linux-arm64", "all", "video", "debug", "doctor", "check", "imports", "patch")
VIDEO = {"format": ("mp4", "webm"), "width": (320, 640, 960, 1280, 1920),
         "quality": ("live", "photo"), "backend": ("cpu", "auto"),
         "fps": (24, 25, 30, 50, 60), "hud": (False, True)}


def preview_command(engine, root, args, run):
    command = [sys.executable, "-B", Path(__file__).resolve().parents[2] / "portable/build.py",
               root, "web", "--engine-build", engine.parent.parent]
    if isinstance(args, dict):
        with tempfile.TemporaryDirectory(prefix="tenon-debug-") as directory:
            plan = Path(directory) / "plan.json"
            plan.write_text(json.dumps(args))
            return run(*command, "--preview-lines", plan)
    if not args:
        return run(engine, "build", root, "--target", "web")
    return run(*command, "--preview-scene", *args)


def video_command(engine, root, movie, data, args):
    if "timeline" in data:
        return [engine, "render", *args, "-o", movie]
    return [engine, "package", root, "--target", "video", "-o", movie, *args]


def options(data, tapes, root=None):
    if not isinstance(data, dict) or data.get("target") not in TARGETS:
        raise ValueError("Unknown build target")
    if data["target"] == "patch":
        from delta import options as delta_options
        return delta_options(data)
    fields = set(data) - {"target"}
    if data["target"] == "video" and "timeline" in fields:
        from time_video import sequence
        return sequence(root, data, VIDEO)
    if data["target"] == "preview" and fields == {"lines"} and isinstance(data["lines"], dict):
        return data["lines"]
    if data["target"] == "preview" and fields in ({"level"}, {"level", "walk"}):
        level = data["level"]
        if (not isinstance(level, str) or not level.startswith("assets/") or not level.lower().endswith(".tnm")
                or re.search(r"[\\\x00-\x1f]", level) or any(not x or x.startswith(".") for x in level.split("/"))):
            raise ValueError("Expected a .tnm scene in assets/")
        if "walk" in data:
            walk = data["walk"]
            if not isinstance(walk, dict) or set(walk) not in (set(), {"eye", "direction"}):
                raise ValueError("Expected a spawn marker or a viewport ray")
            for key, v in walk.items():
                if (not isinstance(v, list) or len(v) != 3 or
                        not all(type(x) in (int, float) and -1e6 <= x <= 1e6 for x in v)):
                    raise ValueError("Invalid walk ray")
                if key == "direction" and not .9999 <= sum(x * x for x in v) <= 1.0001:
                    raise ValueError("Invalid walk direction")
            return [level, "--preview-walk", json.dumps(walk, separators=(",", ":"))]
        return [level]
    if data["target"] == "check" and fields == {"platform"}:
        if data["platform"] not in ("web", "windows", "linux", "linux-live", "linux-arm64", "all"):
            raise ValueError("Unknown check platform")
        return ["--target", data["platform"]]
    if fields == {"adapters"}:
        from adapter_release import environment
        environment(data["target"], data["adapters"])
        return []
    if data["target"] not in ("video", "debug"):
        if fields:
            raise ValueError("Unexpected build option")
        return []
    settings = VIDEO.copy()
    if "shutter" in fields:
        settings["shutter"] = (0, 90, 180, 270, 360)
    debug = data["target"] == "debug"
    if debug:
        del settings["format"]
    if fields != {*settings, "frames", "tape"}:
        raise ValueError("Expected the full capture settings")
    for key, choices in settings.items():
        if type(data[key]) is not type(choices[0]) or data[key] not in choices:
            raise ValueError("Invalid capture setting " + key)
    frames, tape = data["frames"], data["tape"]
    if type(frames) is not int or not (1 <= frames <= 36000):
        raise ValueError("Expected 1 to 36000 frames")
    if type(tape) is not int or not (-1 <= tape < len(tapes)):
        raise ValueError("Unknown replay")
    width = data["width"]
    args = ["--", "--width", str(width), "--height", str(width * 9 // 16),
            "--fps", str(data["fps"]), "--frames", str(frames), "--quality", data["quality"],
            "--backend", data["backend"], "--tone", "filmic"]
    args += ["--headless", "--no-audio"] if debug else ["--layout", "stereo"]
    if data.get("shutter", 0):
        args += ["--shutter", str(data["shutter"])]
    if not data["hud"]:
        args.append("--no-hud")
    if tape >= 0:
        if not tapes[tape].is_file() or tapes[tape].resolve() != tapes[tape]:
            raise ValueError("The replay has moved")
        args += ["--replay", str(tapes[tape])]
    return args


def capture(out, name, demo):
    files = {"--inspect": "-frame.html", "--trace": "-trace.json", "-o": "-frame.png"}
    if demo:
        files["--record"] = "-input.tnr"
    destinations = {key: out / (name + suffix) for key, suffix in files.items()}
    args = ["--demo"] if demo else []
    for key, path in destinations.items():
        args += [key, path]
    return args, list(destinations.values())


def filename(name):
    clean = re.sub(r"[^\w.-]+", "-", name).strip("-.")[:60].rstrip(".")
    if not clean or re.fullmatch(r"(con|prn|aux|nul|com\d|lpt\d)(\..*)?", clean, re.I):
        return "Game"
    return clean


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
    # The suffix of a release ID is random. It cannot order two builds
    # started in the same second, even after a directory move.
    cutoff = None
    for entry in sorted(folder.iterdir(), reverse=True):
        if entry.is_symlink() or not re.fullmatch(r"\d{8}-\d{6}-[a-f0-9]{8}", entry.name):
            continue
        if cutoff and entry.name[:15] < cutoff:
            break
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
                stamp = row.get("created_us", meta.stat().st_mtime_ns // 1000)
                if type(stamp) is int:
                    releases.append((stamp, row))
                    if len(releases) == 20:
                        cutoff = entry.name[:15]
        except (KeyError, TypeError, OSError, ValueError, RecursionError):
            continue
    releases.sort(key=lambda item: item[0], reverse=True)
    return [row for _, row in releases[:20]]


def valid_file(folder, record):
    name = record["name"]
    if not isinstance(name, str) or Path(name).name != name or not re.fullmatch(
            r"[\w.-]+\.(html|mp4|webm|tar[.]gz|zip|json|png|tnr|tnp)", name):
        return False
    f = folder / name
    return (f.is_file() and not f.is_symlink() and f.stat().st_size == record["bytes"]
            and re.fullmatch(r"[a-f0-9]{64}", record["sha256"]))
