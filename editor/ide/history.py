"""Private revision snapshots and reversible deletes. Never overwrite a restored path."""
import json
import os
import re
import secrets
import time

from .files import decode, digest, kind, locate, stamp, valid as allowed
from jobs import Busy, directory


def internal(root, name):
    base = directory(directory(directory(root / ".tenon") / "editor") / name)
    if not base.is_dir() or base.resolve() != base:
        raise ValueError("编辑历史目录不可用")
    return base


def shelf(root, name):
    return directory(internal(root, "history") / digest(name.encode()))


def token():
    return f"{time.time_ns()}-{secrets.token_hex(8)}"


def valid(key):
    return isinstance(key, str) and re.fullmatch(r"\d{16,21}-[0-9a-f]{16}", key)


def remember(root, name, data):
    folder = shelf(root, name)
    dest = folder / token()
    with dest.open("xb") as stream:
        stream.write(data)
    for old in sorted(folder.iterdir(), reverse=True)[32:]:
        if valid(old.name) and not old.is_symlink() and old.is_file():
            old.unlink()


def snapshots(root, name, key=None):
    locate(root, name)
    folder = shelf(root, name)
    if key is not None:
        if not valid(key) or (folder / key).is_symlink() or not (folder / key).is_file():
            raise ValueError("历史记录不存在")
        return decode((folder / key).read_bytes())
    return [{"id": f.name, "size": f.stat().st_size, "time": int(f.name.split("-")[0]) // 10**6}
            for f in sorted(folder.iterdir(), reverse=True)
            if valid(f.name) and not f.is_symlink() and f.is_file()]


def inspect_folder(path, name):
    """Snapshot just what the explorer can show. Include empty subfolders."""
    records, size, files = [], 0, 0

    def visit(parent, prefix):
        nonlocal size, files
        records.append([prefix, "dir", stamp(parent)])
        for child in sorted(parent.iterdir()):
            rel = prefix + "/" + child.name
            if (child.is_symlink() or not allowed(child.name) or len(rel) > 1024
                    or rel.count("/") >= 48 or len(records) >= 60000):
                raise ValueError("目录中存在工程视图不能管理的内容 · " + rel)
            if child.is_dir():
                visit(child, rel)
            elif child.is_file() and kind(child):
                records.append([rel, "file", stamp(child)])
                size += child.stat().st_size
                files += 1
            else:
                raise ValueError("目录中存在不支持的文件 · " + rel)

    visit(path, name)
    return {"revision": digest(json.dumps(records).encode()), "size": size, "count": len(records)-1, "files": files}


def discard(root, path, name, mark, revision=None):
    if name in {"main.bid", "bid.mod", "assets", "prefabs", "sources"}:
        raise ValueError("不能删除项目入口或资源根目录")
    if path.is_dir():
        info = inspect_folder(path, name)
        if (revision or info["count"]) and revision != info["revision"]:
            raise Busy("目录已更改，请重新确认")
    else:
        if stamp(path) != mark:
            raise Busy("文件已更改，请刷新后再试")
        info = {"size": path.stat().st_size}
    key = token()
    folder = internal(root, "trash") / key
    folder.mkdir()
    try:
        with (folder / "info").open("x", encoding="utf8") as stream:
            json.dump({"path": name, "id": key, "time": time.time_ns() // 10**6,
                       "directory": path.is_dir(), **info}, stream)
        os.rename(path, folder / "file")
    except BaseException:
        (folder / "info").unlink(missing_ok=True)
        folder.rmdir()
        raise
    return {"id": key}


def entry(folder):
    if not valid(folder.name) or folder.is_symlink() or not folder.is_dir():
        raise ValueError("未知的回收站记录")
    for p in (folder / "info", folder / "file"):
        if p.is_symlink() or not p.exists():
            raise ValueError("回收站记录不完整")
    data = json.loads((folder / "info").read_bytes())
    if not isinstance(data, dict) or data.get("id") != folder.name or not isinstance(data.get("path"), str):
        raise ValueError("未知的回收站记录")
    return data


def trash(root):
    return [entry(p) for p in sorted(internal(root, "trash").iterdir(), reverse=True) if valid(p.name)]


def restore(root, key):
    if not valid(key):
        raise ValueError("需要回收站记录")
    folder = internal(root, "trash") / key
    data = entry(folder)
    old = folder / "file"
    from .writes import destination
    path = destination(root, data["path"], folder=old.is_dir())
    if old.is_dir():
        from .folders import publish
        snap = inspect_folder(old, data["path"])
        if data.get("revision"):
            if snap["revision"] != data["revision"]:
                raise Busy("回收站目录已更改，请先检查文件")
        elif snap["count"]:
            raise ValueError("旧目录记录中含有未知内容")
        publish(old, path)
    elif old.is_file():
        os.link(old, path)
        old.unlink()
    else:
        raise ValueError("只允许还原普通文件")
    (folder / "info").unlink()
    folder.rmdir()
    return data
