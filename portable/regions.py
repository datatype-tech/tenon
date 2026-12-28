"""Compile per-region file lists to immutable 64 KiB payloads."""
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import struct
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "editor"))
from library.partitions import entries
sys.path.pop(0)

EXTENSIONS = {".png", ".jpeg", ".jpg", ".glb", ".gltf", ".bin", ".hdr", ".tgi"}


def relative(name):
    if not isinstance(name, str) or not name or "\\" in name or ":" in name or "\0" in name:
        raise ValueError(f"Invalid region asset {name!r}")
    key = PurePosixPath(name)
    if key.is_absolute() or not key.parts or key.as_posix() != name or ".." in key.parts:
        raise ValueError(f"Expected a path inside the world: {name!r}")
    return key


def manifest(project, name):
    key = relative(name)
    path = project / key
    if (key.parts[0] != "assets" or key.suffix != ".tnw" or not path.is_file()
            or path.stat().st_size > 2**20 or any(p.is_symlink() for p in [path, *path.parents]
                                                if project in p.parents)):
        raise ValueError(f"Invalid world index {name!r}")
    data = json.loads(path.read_text("utf-8"))
    if (not isinstance(data, dict) or data.get("version") != 1 or
            not isinstance(data.get("regions"), list) or not 1 <= len(data["regions"]) <= 1024):
        raise ValueError(f"Expected 1–1024 regions in {name!r}")
    if "tiles" in data or "margin" in data:
        raise ValueError("Compile spatial tiles with tenon assets --world first")
    budget = data.get("budget_kib", 32768)
    cache = data.get("models_kib", 0)
    if type(cache) not in (int, float) or not 0 <= cache <= 262144 or int(cache) != cache:
        raise ValueError("Invalid region model cache size")
    prepare, duration = data.get("prepare", 0), data.get("prepare_ms", 0)
    if (type(prepare) not in (int, float) or not 0 <= prepare <= 1024 or int(prepare) != prepare or
            type(duration) not in (int, float) or not 0 <= duration <= 1000 or duration and not prepare):
        raise ValueError("Invalid region preparation limit")
    if type(budget) not in (int, float) or not 64 <= budget <= 524288 or int(budget) != budget:
        raise ValueError("Invalid region cache size")
    names = set()
    for region in data["regions"]:
        if not isinstance(region, dict) or not isinstance(region.get("files"), list):
            raise ValueError(f"Expected a region file list in {name!r}")
        level = relative(region.get("level"))
        if level.suffix != ".tnm" or not (path.parent / level).is_file():
            raise ValueError(f"Invalid region level {level}")
        for item in entries(region.get("layers", [])):
            component = path.parent / item["level"]
            if not component.is_file() or any(p.is_symlink() for p in (component, *component.parents)
                                              if project in p.parents):
                raise ValueError(f"Invalid sublevel {component}")
        size = 0
        for item in {relative(f) for f in region["files"]}:
            if item.suffix not in EXTENSIONS or not (path.parent / item).is_file():
                raise ValueError(f"Invalid region payload {item}")
            size += (path.parent / item).stat().st_size
            names.add((key.parent / item).as_posix())
        if size > 1024 * budget:
            raise ValueError(f"Region {level} needs at least {(size+1023)//1024} KiB of encoded assets")
    if len(names) > 8192:
        raise ValueError("A world can contain up to 8192 distinct payload files")
    return names


def encode(work, src, dest):
    from chunks import BLOCK, checksum
    length = src.seek(0, 2)
    if not 0 < length <= 512 * 1024 * 1024:
        raise ValueError(f"Invalid region file size {src.name}")
    src.seek(0)
    dest.write(struct.pack("<4sI", b"TRF1", length))
    blocks = work / "pages"
    blocks.mkdir(exist_ok=True)
    copied = 0
    while part := src.read(BLOCK):
        digest = sha256(part).digest()
        (blocks / (digest.hex() + ".tpg")).write_bytes(part)
        dest.write(digest + struct.pack("<I", checksum(part)))
        copied += len(part)
    if copied != length:
        raise ValueError(f"Asset changed while packaging {src.name}")
