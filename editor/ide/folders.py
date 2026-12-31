"""Stream an imported tree into a hidden sibling and expose only the finished folder."""
import ctypes
from contextlib import nullcontext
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
PROJECT_ITEMS = 4096
PROJECT_BYTES = 128 << 20
PROJECT_FILE = 32 << 20
PROJECT_HEADER = 4 << 20
PROJECT_LIMIT = PROJECT_BYTES + PROJECT_HEADER + 4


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


def index(source, length, folder, *, project=False):
    """Validate every path and byte count before creating any destination files."""
    if not 4 < length <= (PROJECT_LIMIT if project else BATCH_LIMIT):
        raise ValueError("导入请求过大或为空")
    size = int.from_bytes(source.read(4), "little")
    if not 0 < size <= min(PROJECT_HEADER if project else HEADER_LIMIT, length - 4):
        raise ValueError("目录清单长度无效")
    manifest = json.loads(source.read(size))
    limit = PROJECT_ITEMS if project else MAX_FILES
    if not isinstance(manifest, list) or not 1 <= len(manifest) <= limit:
        raise ValueError(f"目录需要包含 1 至 {limit} 项")
    paths, known, explicit, total = [], {}, set(), size + 4
    for entry in manifest:
        if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
            raise ValueError("目录清单格式错误")
        rel, count = entry["path"], entry.get("size")
        folder_entry = entry.get("directory", False)
        if type(count) is not int or not 0 <= count <= (PROJECT_FILE if project else UPLOAD_LIMIT):
            raise ValueError(f"文件大小无效或超过上限 · {rel}")
        if type(folder_entry) is not bool or folder_entry and (not project or count != 0):
            raise ValueError("目录记录无效")
        parts = rel.split("/")
        if folder.count("/") + len(parts) >= 48 or len(folder) + 1 + len(rel) > 1024:
            raise ValueError("路径过长或嵌套过深")
        path = Path()
        for i, part in enumerate(parts):
            if not valid(part):
                raise ValueError("导入路径包含受保护目录或非法字符")
            portable(part)
            path /= part
            label = key(path.as_posix())
            directory = i + 1 < len(parts) or folder_entry
            if label in known and (not directory or known[label] != (path, True)):
                raise ValueError(f"重复文件、大小写或目录冲突 · {rel}")
            known[label] = path, directory
        if rel in explicit or project and len(known) > PROJECT_ITEMS:
            raise ValueError("工程目录或文件重复，或总数超过 4096 项")
        explicit.add(rel)
        if not folder_entry and kind(path) is None:
            raise ValueError(f"不支持的文件类型 · {rel}")
        paths.append((rel, None if folder_entry else count))
        total += count
    if total != length or project and total - size - 4 > PROJECT_BYTES:
        raise ValueError("目录总大小与清单不匹配，或超过上限")
    if project:
        entries = dict(paths)
        for name in ("main.bid", "bid.mod"):
            if not entries.get(name) or entries[name] > TEXT_LIMIT:
                raise ValueError(f"缺少可编辑的 {name}")
    return paths


def upload(root, folder, source, length, *, project=False, lock=None):
    """Stage the complete tree. Workspace imports do not open the project or run its scripts."""
    if project and (not folder or "/" in folder or not valid(folder)):
        raise ValueError("请填写有效的项目文件夹名")
    dest = destination(root, folder, True)
    entries = index(source, length, folder, project=project)
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".tenon-import-") as temp:
        staged = Path(temp) / "payload"
        for name, size in entries:
            target = staged / name
            if size is None:
                target.mkdir(parents=True, exist_ok=True)
                continue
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
        with lock if lock is not None else nullcontext():
            destination(root, folder, True)
            publish(staged, dest)
    return {"path": folder, "count": sum(size is not None for _, size in entries)}
