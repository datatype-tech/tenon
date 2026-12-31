"""Apply reviewed changes and retain a separately verified inverse for undo."""
import os
from pathlib import Path
import tempfile

from ide import history
from jobs import Busy
from . import packet, review, storage


def backup(root, label, changes):
    """The inverse is written first, so an interrupted operation can also be recovered."""
    inverse = packet.Bundle("change", label)
    for name, (prior, after) in changes.items():
        inverse.rows[name] = packet.identity(after), inverse.include(prior)
    key = history.token()
    path = storage.shelf(root, "undo") / key
    inverse.write(path)
    if packet.read(path).index() != inverse.index():
        raise ValueError("撤销记录校验失败")
    return key, path


def require(root, name, prior):
    path = storage.locate(root, name)
    if storage.revision(path) != packet.identity(prior):
        raise Busy(f"文件发生变化，请重新审阅 · {name}")
    return path


def replace(root, name, prior, result, created):
    path = require(root, name, prior)
    if result is None:
        path.unlink()
        return
    parent = root
    for part in path.parent.relative_to(root).parts:
        parent /= part
        if parent.is_symlink():
            raise Busy(f"目录发生变化 · {name}")
        if not parent.exists():
            parent.mkdir()
            created.append(parent)
    mode = path.stat().st_mode & 0o777 if prior is not None else 0o644
    handle = tempfile.NamedTemporaryFile(dir=parent, prefix=".tenon-change-", delete=False)
    temp = Path(handle.name)
    try:
        with handle:
            handle.write(result)
            handle.flush()
            os.fsync(handle.fileno())
        temp.chmod(mode)
        if require(root, name, prior) != path:
            raise Busy(f"路径发生变化 · {name}")
        if prior is None:
            os.link(temp, path)
        else:
            os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def commit(root, label, changes):
    if not changes:
        return {"changed": [], "undo": None}
    key, archive = backup(root, label, changes)
    completed, created = [], []
    try:
        for name, (prior, data) in changes.items():
            replace(root, name, prior, data, created)
            completed.append(name)
        for name, (_, after) in changes.items():
            require(root, name, after)
    except BaseException as cause:
        failed = []
        for name in reversed(completed):
            before, after = changes[name]
            try:
                replace(root, name, after, before, [])
            except (OSError, ValueError):
                failed.append(name)
        for parent in reversed(created):
            try:
                parent.rmdir()
            except OSError:
                pass
        if failed:
            raise Busy(f"外部改动阻止恢复 {failed[0]}，请检查撤销记录 {key}") from cause
        archive.unlink(missing_ok=True)
        raise
    return {"changed": completed, "undo": key}


def apply(app, root, bundle, version, choices=None):
    if not isinstance(version, str) or not packet.ID.fullmatch(version):
        raise ValueError("请先审阅当前工程的差异")
    with storage.exclusive(root):
        doc, changes = review.inspect(app, root, bundle, choices, expected=version)
        if doc["pending"]:
            raise ValueError(f"还有 {doc['pending']} 处冲突未选择")
        return commit(root, bundle.label, changes)


def undo(app, root, key):
    """Only touch files which still match one side of the recorded transaction."""
    with storage.exclusive(root):
        bundle = packet.read(storage.record(root, "undo", key))
        _, changes = review.inspect(app, root, bundle, undo=True)
        return commit(root, ("撤销 · " + bundle.label)[:120], changes)
