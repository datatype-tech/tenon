"""Stage the default project's editable sources separately from its large binary assets."""
from base64 import b64decode, b64encode
from hashlib import sha256
import json
import os
import shutil
import subprocess
from pathlib import Path
from zipfile import ZipFile

BINARY = {".jpg": ".jpg", ".png": ".png", ".hdr": ".bin", ".tgi": ".bin", ".bin": ".bin"}


def preview(data):
    """Use the engine's optional FFmpeg tool to produce small catalog thumbnails."""
    program = os.getenv("TENON_FFMPEG") or shutil.which("ffmpeg")
    if not program:
        return None
    result = subprocess.run([program, "-hide_banner", "-loglevel", "error", "-threads", "1",
                             "-protocol_whitelist", "pipe", "-f", "image2pipe", "-i", "pipe:0",
                             "-vf", "scale=144:144:force_original_aspect_ratio=decrease",
                             "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "6", "-threads", "1",
                             "-f", "image2pipe", "pipe:1"], input=data, stdout=subprocess.PIPE,
                            check=True, timeout=20)
    if not result.stdout.startswith(b"\xff\xd8") or len(result.stdout) > 65536:
        raise ValueError("Invalid thumbnail")
    return b64encode(result.stdout).decode("ascii")


def compress_view(folder, directory):
    """Prefer lossless WebP only when all four decoded channels match the source PNG."""
    program = os.getenv("TENON_FFMPEG") or shutil.which("ffmpeg")
    file = folder / "view.json"
    if not program or not file.is_file():
        return
    view = json.loads(file.read_bytes())
    original = b64decode(view["image"], validate=True)

    def convert(source, *flags):
        return subprocess.run([program, "-nostdin", "-loglevel", "error", "-threads", "1",
                               "-protocol_whitelist", "pipe", "-f", "image2pipe", "-i", "pipe:0",
                               "-frames:v", "1", "-threads", "1", *flags, "pipe:1"],
                              input=source, stdout=subprocess.PIPE, check=True, timeout=40).stdout

    def pixels(source):
        return convert(source, "-f", "rawvideo", "-pix_fmt", "rgba")

    try:
        encoded = convert(original, "-f", "image2pipe", "-c:v", "libwebp", "-pix_fmt", "bgra",
                          "-lossless", "1", "-compression_level", "4")
        if not encoded or len(encoded) >= len(original):
            return
        raw = pixels(original)
        if not raw or raw != pixels(encoded):
            return
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return
    digest = sha256(original).hexdigest()
    (directory / (digest + ".png")).write_bytes(original)
    view["originalPNG"] = digest
    view["image"] = b64encode(encoded).decode("ascii")
    file.write_text(json.dumps(view, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(f"Lossless startup image: {len(original)} -> {len(encoded)} bytes")


def stage(folder):
    """Keep the original ZIP available for export and derive immutable, same-origin asset URLs."""
    file = folder / "tree.json"
    tree = json.loads(file.read_bytes())
    rows = [item for item in tree["items"] if item["kind"] != "dir"]
    names = {item["path"] for item in rows}
    if len(names) != len(rows) or "startup" in tree:
        raise ValueError("Expected an unmodified project tree with unique paths")
    texts = {}
    directory = folder / "resources"
    directory.mkdir()
    with ZipFile(folder / "Meridian.zip") as archive:
        if len(names) != len(archive.namelist()) or names != set(archive.namelist()):
            raise ValueError("Sample tree differs from the original ZIP")
        for item in rows:
            name = item["path"]
            payload = archive.read(name)
            digest = sha256(payload).hexdigest()
            if digest != item["stamp"] or len(payload) != item["size"]:
                raise ValueError("Sample payload differs from the project tree: " + name)
            thumb = item.get("thumbnail")
            if thumb and Path(thumb).name == thumb and thumb.endswith(".png"):
                tile = preview((folder / thumb).read_bytes())
                if tile:
                    item["tile"] = tile
            suffix = BINARY.get(Path(name).suffix.lower())
            if (not suffix or not name.startswith("assets/") or item.get("editable")
                    or len(payload) < 16384):
                texts[name] = b64encode(payload).decode("ascii")
                continue
            target = directory / (digest + suffix)
            if not target.exists():
                with target.open("xb") as stream:
                    stream.write(payload)
            elif target.read_bytes() != payload:
                raise ValueError("Sample resource collision")
            item["page"] = target.relative_to(folder).as_posix()
            if item["kind"] == "image":
                tile = preview(payload)
                if tile:
                    item["tile"] = tile
    compress_view(folder, directory)
    tree["startup"] = texts
    file.write_text(json.dumps(tree, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(f"Editor sample: {len(texts)} initial files, {len(rows) - len(texts)} deferred assets")
