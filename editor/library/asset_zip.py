"""Portable Tenon asset archives. Store data files only and retain their project paths."""
from hashlib import sha256
import json
from pathlib import PurePosixPath
import re
import stat
from zipfile import BadZipFile, ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo
import zlib

from .document import identifier
from .move_tree import key, portable
from .recipes import unique

INDEX = "tenon-pack.json"
SUFFIXES = set(".tnm .tnw .tgi .tvg .tvt .tnam .tnav .gltf .glb .bin .hdr .jpg .jpeg .png .webp "
               ".wav .ogg .flac .mp3 .ttf .otf .json .txt .md".split())
SOURCES = {".gltf", ".glb", ".bin", ".png", ".jpg", ".jpeg", ".webp"}
LIMIT = 1024**3
COUNT = 16384
MANIFEST_BYTES = 4 * 1024**2
ARCHIVE_BYTES = LIMIT + 16 * 1024**2


def asset(name, root=False, author=False):
    if not isinstance(name, str) or len(name.encode()) > 4095:
        raise ValueError("无效的资源名")
    p = PurePosixPath(name)
    if len(p.parts) < 2 or p.as_posix() != name or p.is_absolute() or len(p.parts) > 96:
        raise ValueError(f"无效的相对路径 {name}")
    if p.parts[0] == "prefabs" and p.suffix == ".tnpf":
        if len(p.parts) == 3 and p.parts[1] == ".history" and not root and re.fullmatch("[0-9a-f]{64}", p.stem):
            return name
        if len(p.parts) != 2:
            raise ValueError(f"无效的预制体路径 {name}")
        identifier(p.stem)
    elif author and not root and p.parts[0] == "sources":
        if p.suffix.lower() not in SOURCES:
            raise ValueError(f"不支持打包此类源文件 {name}")
    elif p.parts[0] != "assets" or p.suffix.lower() not in SUFFIXES:
        raise ValueError(f"不能打包此类文件 {name}")
    for part in p.parts:
        portable(part)
        if len(part.encode()) > 255:
            raise ValueError(f"文件名太长 {part}")
    return name


def paths(names, author=False):
    if not 1 <= len(names) <= COUNT:
        raise ValueError(f"每个资源包允许 1–{COUNT} 个文件")
    seen = {}
    for name in names:
        asset(name, author=author)
        path = PurePosixPath(name)
        for part in (path, *path.parents):
            text = part.as_posix()
            existing = seen.setdefault(key(text), text)
            if text != existing or (path != part and text in names):
                raise ValueError(f"包内路径冲突 {name} 与 {existing}")


def encode(doc):
    return json.dumps(doc, sort_keys=True, ensure_ascii=False, separators=(",", ":"),
                      allow_nan=False).encode()


def info(name):
    entry = ZipInfo(name)
    entry.create_system = 3
    entry.external_attr = (stat.S_IFREG | 0o644) << 16
    entry.compress_type = ZIP_DEFLATED
    return entry


def copy(source, dest, budget):
    h, total = sha256(), 0
    for block in iter(lambda: source.read(1024**2), b""):
        total += len(block)
        if total > budget:
            raise ValueError("包体超过 1 GiB 或与清单大小不符")
        h.update(block)
        dest.write(block)
    return {"size": total, "sha256": h.hexdigest()}


def write(root, output, spec, names):
    record = {}
    paths(names, "rules" in spec)
    budget = LIMIT
    with ZipFile(output, "x", allowZip64=False) as archive:
        for name in sorted(names):
            with (root / name).open("rb") as src, archive.open(info(name), "w") as dest:
                record[name] = copy(src, dest, budget)
            budget -= record[name]["size"]
        data = dict(spec, files=record, version=2 if "rules" in spec else 1)
        manifest = encode(data)
        if len(manifest) > MANIFEST_BYTES:
            raise ValueError("资源包清单超过 4 MiB")
        archive.writestr(info(INDEX), manifest)
    return data


def _read(archive, root):
    files = archive.infolist()
    if len(files) > COUNT + 1:
        raise ValueError("资源包文件数超过上限")
    names = set()
    for item in files:
        mode = stat.S_IFMT(item.external_attr >> 16)
        if (item.is_dir() or item.filename != item.orig_filename or item.filename in names or
                item.flag_bits & 1 or item.compress_type not in (ZIP_STORED, ZIP_DEFLATED) or
                mode not in (0, stat.S_IFREG)):
            raise ValueError(f"无效的 ZIP 成员 {item.filename}")
        names.add(item.filename)
    if INDEX not in names or archive.getinfo(INDEX).file_size > MANIFEST_BYTES:
        raise ValueError(f"需要包含 {INDEX} 的 Tenon 资源包")
    names.remove(INDEX)
    data = json.loads(archive.read(INDEX), object_pairs_hook=unique)
    if not isinstance(data, dict) or type(data.get("version")) is not int or data["version"] not in (1, 2):
        raise ValueError("无效的资源包版本")
    keys = {"version", "roots", "files", "stream", "sdk"}
    if data["version"] == 2:
        keys.add("rules")
        if not isinstance(data.get("rules"), list) or not 1 <= len(data["rules"]) <= 1024:
            raise ValueError("无效的资源包导入规则")
    paths(names, data["version"] == 2)
    if set(data) != keys or not isinstance(data["files"], dict) or set(data["files"]) != names:
        raise ValueError("资源包与清单不符")
    for field in ("roots", "stream", "sdk"):
        entries = data[field]
        if (not isinstance(entries, list) or not all(isinstance(p, str) for p in entries)
                or sorted(set(entries)) != entries):
            raise ValueError(f"资源包清单无效 {field}")
    budget = LIMIT
    for name in sorted(names):
        expected = data["files"][name]
        size = archive.getinfo(name).file_size
        if (not isinstance(expected, dict) or type(expected.get("size")) is not int
                or size != expected["size"] or size > budget):
            raise ValueError(f"文件大小与清单不符 {name}")
        dest = root / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        with archive.open(name) as src, dest.open("xb") as out:
            if copy(src, out, size) != expected:
                raise ValueError(f"文件摘要与清单不符 {name}")
        budget -= size
    return data


def read(file, root):
    if file.is_symlink() or not file.is_file() or file.stat().st_size > ARCHIVE_BYTES:
        raise ValueError("请选择有效的资源包文件")
    try:
        with ZipFile(file) as archive:
            return _read(archive, root)
    except (BadZipFile, zlib.error, EOFError, NotImplementedError) as exc:
        raise ValueError("资源包不完整或压缩格式不受支持") from exc
