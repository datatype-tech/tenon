"""Describe everything that would disappear when a source directory is retired."""
import os
from pathlib import Path
import stat
import unicodedata

from .graph import SKIP
from .recipes import file


def key(name):
    return unicodedata.normalize("NFC", name).casefold()


def portable(part):
    if part in SKIP or part.startswith((".", "build-")):
        raise ValueError(f"目录或文件不参与引擎索引 {part}")
    reserved = {"CON", "AUX", "NUL", "PRN"} | {f"{p}{n}" for p in ("COM", "LPT") for n in range(1, 10)}
    if (any(c in part for c in '<>:"/\\|?*') or part.strip() != part or not part.isprintable()
            or part[-1] == "." or part.split(".")[0].upper() in reserved):
        raise ValueError(f"请使用跨平台有效的文件名 {part}")


def paths(root, source, dest):
    old, new = file(root, source), file(root, dest)
    if not old.is_dir() and (not old.is_file() or not old.suffix or old.suffix != new.suffix):
        raise ValueError("请选择现有文件夹，或选择文件并保留扩展名。")
    a, b = old.relative_to(root), new.relative_to(root)
    for part in a.parts:
        portable(part)
    if a.parts[0] != b.parts[0]:
        raise ValueError("源文件和发布资源应保留在各自的根目录。")
    if a in b.parents:
        raise ValueError("不能移动到自身的子目录。")
    cursor = root
    for part in b.parts:
        portable(part)
        if cursor.exists() and not cursor.is_dir():
            raise ValueError(f"目标上级不是目录 {cursor.name}")
        if cursor.is_dir() and any(key(p.name) == key(part) and p.name != part for p in cursor.iterdir()):
            raise ValueError(f"目标路径存在大小写冲突 {dest}")
        cursor /= part
    if new.exists():
        raise ValueError(f"目标已存在 {dest}")
    return a, b


def inventory(path):
    """Include empty folders. Refuse ignored or special descendants instead of losing them."""
    entries = {}
    queue = [Path()]
    while queue:
        name = queue.pop()
        target = path / name
        meta = target.lstat()
        folder = stat.S_ISDIR(meta.st_mode)
        if stat.S_ISLNK(meta.st_mode):
            raise ValueError(f"目录中含有符号链接 {name}")
        if not folder and not stat.S_ISREG(meta.st_mode):
            raise ValueError(f"目录中含有特殊文件 {name}")
        entries[name] = (meta.st_dev, meta.st_ino, meta.st_mode, meta.st_size, meta.st_mtime_ns)
        if folder:
            seen = set()
            with os.scandir(target) as children:
                for child in children:
                    portable(child.name)
                    token = key(child.name)
                    if token in seen:
                        raise ValueError(f"目录内有大小写冲突 {name / child.name}")
                    seen.add(token)
                    queue.append(name / child.name)
    return entries
