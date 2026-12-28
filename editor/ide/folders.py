"""Stream an imported tree into a hidden sibling and expose only the finished folder."""
import ctypes
import json
import os
from pathlib import Path
import tempfile

from library.move_tree import key, portable
from .files import kind, read, TEXT, TEXT_LIMIT, UPLOAD_LIMIT, valid
from .writes import destination, flush

BATCH_LIMIT = 512 << 20
HEADER_LIMIT = 1 << 20
MAX_FILES = 2048


def publish(payload, target):
    # Do not replace an empty folder another application may just have made.
    rename = getattr(ctypes.CDLL(None, use_errno=True), "renameat2", None)
    if rename is None:
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
        os.rename(payload, target)
    elif rename(-100, os.fsencode(payload), -100, os.fsencode(target), 1) != 0:  # RENAME_NOREPLACE
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code), target.name)


def index(source, length, folder):
    if not 4 < length <= BATCH_LIMIT:
        raise ValueError("目录导入请求超过 512 MiB 或为空")
    size = int.from_bytes(source.read(4), "little")
    if not 0 < size <= min(HEADER_LIMIT, length - 4):
        raise ValueError("目录清单长度无效")
    manifest = json.loads(source.read(size))
    if not isinstance(manifest, list) or not 1 <= len(manifest) <= MAX_FILES:
        raise ValueError("目录需要包含 1 至 2048 个文件")
    paths, known, total = [], {}, size + 4
    for entry in manifest:
        if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
            raise ValueError("目录清单格式错误")
        rel, count = entry["path"], entry.get("size")
        if type(count) is not int or not 0 <= count <= UPLOAD_LIMIT:
            raise ValueError(f"文件大小无效或超过 128 MiB · {rel}")
        parts = rel.split("/")
        if folder.count("/") + len(parts) >= 48 or len(folder) + 1 + len(rel) > 1024:
            raise ValueError("路径过长或嵌套过深")
        path = Path()
        for i, part in enumerate(parts):
            if not valid(part):
                raise ValueError(f"导入路径包含受保护目录或非法字符 · {rel}")
            portable(part)
            path /= part
            label = key(path.as_posix())
            directory = i + 1 < len(parts)
            if label in known and (not directory or known[label] != (path, True)):
                raise ValueError(f"重复文件、大小写或目录冲突 · {rel}")
            known[label] = path, directory
        if kind(path) is None:
            raise ValueError(f"不支持的文件类型 · {rel}")
        paths.append((rel, count))
        total += count
    if total != length:
        raise ValueError("目录总大小与清单不匹配")
    return paths


def upload(root, folder, source, length):
    dest = destination(root, folder, True)
    entries = index(source, length, folder)
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".tenon-import-") as temp:
        staged = Path(temp) / "payload"
        for name, size in entries:
            target = staged / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as out:
                left = size
                while left:
                    data = source.read(min(left, 262144))
                    if not data:
                        raise ValueError(f"文件传输中断 · {name}")
                    out.write(data)
                    left -= len(data)
                flush(out)
            if kind(target) in TEXT and size <= TEXT_LIMIT:
                read(target)
        destination(root, folder, True)
        publish(staged, dest)
    return {"path": folder, "count": len(entries)}
