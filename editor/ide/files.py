"""One project's readable tree. SDK scripts and guides have a separate, read-only namespace."""
import hashlib
import mimetypes
import os
from pathlib import Path
import re

from library.graph import SKIP

SDK = Path(__file__).resolve().parents[2]
TEXT_LIMIT = 4 << 20
UPLOAD_LIMIT = 128 << 20
CONFIG = {"bid.mod", "tenon.assets", "tenon.imports", "tenon.stream", "tenon.workers", "tenon.web"}
TYPES = {
    "script": "bid", "scene": "tnm", "prefab": "tnpf", "motion": "tnam", "nav": "tnav",
    "json": "json gltf tnw tnfx", "code": "html js mjs css wgsl glsl vert frag comp", "text": "txt md tml csv toml",
    "image": "png jpg jpeg webp gif bmp avif", "texture": "hdr exr tga dds ktx2 tvt", "model": "glb obj",
    "audio": "wav ogg mp3 m4a flac", "video": "mp4 webm", "font": "ttf otf woff woff2",
    "data": "bin tgi tvg tnr tns",
}
EXT = {suffix: kind for kind, group in TYPES.items() for suffix in group.split()}
TEXT = {"script", "scene", "prefab", "motion", "nav", "json", "code", "text", "config"}
INLINE = {"image", "audio", "video", "font"}
DENY = re.compile(r'[\x00-\x1f\x7f<>:"\\|?*]|[\ud800-\udfff]')


def valid(part, *, sdk_file=False):
    """SDK documentation may have a build- prefix. Keep generated directories excluded."""
    return (bool(part) and not part.startswith((".", " ")) and not part.endswith((" ", "."))
            and (sdk_file or not part.startswith("build-"))
            and part not in SKIP and part not in {"$sdk", "target"} and not DENY.search(part)
            and len(part.encode()) <= 240)


def kind(path):
    if path.name in CONFIG:
        return "config"
    return EXT.get(path.suffix.lower()[1:])


def locate(root, name, *, folder=False, new=False, sdk=False):
    if not isinstance(name, str) or not 1 <= len(name) <= 1024:
        raise ValueError("需要工程相对路径")
    sdk_file = sdk and name.startswith("$sdk/")
    if sdk_file:
        if folder or new:
            raise ValueError("SDK 文档只可读取")
        root, name = SDK, name[5:]
        if not name.startswith(("engine/", "native/", "guides/", "samples/")):
            raise ValueError("未知的 SDK 路径")
        if not name.endswith((".bid", ".md")):
            raise ValueError("仅可查看 SDK 脚本和文档")
    path = root
    parts = name.split("/")
    if (len(parts) > 48 or not all(valid(part) for part in parts[:-1])
            or not valid(parts[-1], sdk_file=sdk_file)):
        raise ValueError("路径包含受保护目录或非法字符")
    for part in parts:
        path /= part
        if path.is_symlink():
            raise ValueError("编辑器不会跟随符号链接")
    if not folder and not kind(path):
        raise ValueError("不支持此文件类型")
    if new:
        if path.exists() or not path.parent.is_dir():
            raise ValueError("目标已存在或上级目录不存在")
    elif not (path.is_dir() if folder else path.is_file()):
        raise ValueError("找不到文件或目录 " + name)
    return path


def stamp(path):
    info = path.stat()
    return f"{info.st_ino:x}-{info.st_size:x}-{info.st_mtime_ns:x}"


def item(path, name):
    if path.is_dir():
        return {"path": name, "kind": "dir"}
    size = path.stat().st_size
    return {"path": name, "kind": kind(path), "size": size, "stamp": stamp(path),
            "editable": kind(path) in TEXT and size <= TEXT_LIMIT and not name.startswith("$sdk/"),
            "mime": mimetypes.guess_type(path.name)[0] or "application/octet-stream"}


def tree(root):
    total = 0
    for base, dirs, names in os.walk(root):
        folder = Path(base)
        dirs[:] = sorted(d for d in dirs if valid(d) and not (folder / d).is_symlink())
        if len(folder.relative_to(root).parts) >= 47:
            dirs.clear()
        for name in dirs + sorted(names):
            path = folder / name
            if not valid(name) or path.is_symlink() or not (name in dirs or (kind(path) and path.is_file())):
                continue
            rel = path.relative_to(root).as_posix()
            if len(rel) > 1024:
                continue
            total += 1
            if total > 60000:
                raise ValueError("工程文件超过六万项，请把生成物移至 build 目录")
            yield item(path, rel)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(path):
    with path.open("rb") as stream:
        data = stream.read(TEXT_LIMIT + 1)
    if kind(path) not in TEXT or len(data) > TEXT_LIMIT or b"\0" in data:
        raise ValueError(f"{path.name} 不是 4 MiB 以内的文本文件")
    data.decode("utf-8")
    return data


def decode(data):
    return {"revision": digest(data), "text": data.decode("utf-8-sig").replace("\r\n", "\n"),
            "bom": data.startswith(b"\xef\xbb\xbf"), "eol": "CRLF" if b"\r\n" in data else "LF"}


def encode(text, prior=b""):
    if not isinstance(text, str) or "\0" in text:
        raise ValueError("需要 UTF-8 文本")
    text = text.replace("\r\n", "\n")
    if b"\r\n" in prior:
        text = text.replace("\n", "\r\n")
    data = text.encode("utf-8-sig" if prior.startswith(b"\xef\xbb\xbf") else "utf-8")
    if len(data) > TEXT_LIMIT:
        raise ValueError("文件超过 4 MiB，无法在编辑器中保存")
    return data


def document(root, name):
    path = locate(root, name, sdk=True)
    return {**item(path, name), **decode(read(path))}
