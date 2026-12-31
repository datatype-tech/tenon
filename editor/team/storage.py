"""Limit collaboration to editable project paths and their local history."""
from contextlib import contextmanager
import hashlib
import os
from pathlib import Path

from ide import files, history
from jobs import Busy, directory
from library.move_tree import key, portable

MAX_PATHS = 2048
MAX_BUNDLE = 256 << 20
PINNED = {"bid.mod", "main.bid"}


def project(root):
    for name in PINNED:
        files.locate(root, name)
    return root


def parts(name):
    if not isinstance(name, str) or not 1 <= len(name) <= 1024:
        raise ValueError("需要工程相对路径")
    path = name.split("/")
    if len(path) > 48 or not files.kind(Path(name)) or not all(map(files.valid, path)):
        raise ValueError(f"协作包包含不支持的路径 · {name}")
    for part in path:
        portable(part)
    return path


def unique(names):
    """Reject case-only collisions and file-to-directory swaps even on a Linux host."""
    spellings, directories, leaves = {}, set(), set()
    for name in names:
        items = parts(name)
        path = ""
        for part in items:
            parent = path
            path += ("/" if path else "") + part
            if spellings.setdefault(key(path), path) != path or parent in leaves:
                raise ValueError(f"同名、大小写或目录冲突 · {path}")
            directories.add(parent)
        if name in directories or name in leaves:
            raise ValueError(f"路径重复或与目录冲突 · {name}")
        leaves.add(name)


def locate(root, name, cache=None):
    node = root
    for part in parts(name):
        if node.is_dir():
            if cache is None or node not in cache:
                spellings = {key(p.name): p.name for p in node.iterdir()}
                if cache is not None:
                    cache[node] = spellings
            else:
                spellings = cache[node]
            if spellings.get(key(part), part) != part:
                raise ValueError(f"本机存在同名路径 · {name}")
        elif node.exists():
            raise ValueError(f"上级路径不是目录 · {name}")
        node /= part
        if node.is_symlink():
            raise ValueError(f"协作不会跟随符号链接 · {name}")
    if node.exists() and not node.is_file():
        raise ValueError(f"目标不是文件 · {name}")
    return node


def revision(path):
    if not path.exists():
        return None
    state = hashlib.sha256()
    with path.open("rb") as stream:
        while data := stream.read(1 << 20):
            state.update(data)
    return state.hexdigest()


def load(path, expected):
    if expected is None:
        if path.exists() or path.is_symlink():
            raise Busy(f"检查后文件发生变化 · {path.name}")
        return None
    with path.open("rb") as stream:
        data = stream.read(files.UPLOAD_LIMIT + 1)
    if len(data) > files.UPLOAD_LIMIT:
        raise ValueError(f"协作文件最大 128 MiB · {path.name}")
    if files.digest(data) != expected:
        raise Busy(f"读取期间文件发生变化 · {path.name}")
    return data


def shelf(root, role):
    if role not in ("base", "undo", "inbox"):
        raise ValueError("协作记录类型无效")
    return directory(history.internal(root, "team") / role)


def record(root, role, token):
    if not history.valid(token):
        raise ValueError("协作记录编号无效")
    path = shelf(root, role) / token
    if not path.is_file() or path.is_symlink():
        raise ValueError("找不到协作记录")
    return path


@contextmanager
def exclusive(root):
    """Serialize CLI and editor commits. OS file locks are released when the process exits."""
    project(root)
    lock = history.internal(root, "team") / "busy"
    if lock.is_symlink() or (lock.exists() and not lock.is_file()):
        raise ValueError("协作锁不可用")
    with lock.open("a+b") as handle:
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise Busy("协作操作正在进行，请稍后重试") from error
        yield
