"""Preflight all tabs, stage on the destination filesystem and keep rollback copies."""
from contextlib import contextmanager, ExitStack
import os
from pathlib import Path
import stat
import tempfile

from jobs import Busy
from library.graph import Graph
from library.move_tree import portable, key
from . import history, modules
from .files import TEXT, UPLOAD_LIMIT, digest, encode, item, kind, locate, read, stamp


def destination(root, name, folder=False):
    path = locate(root, name, folder=folder, new=True)
    portable(path.name)
    if any(key(p.name) == key(path.name) for p in path.parent.iterdir()):
        raise ValueError("名称与现有文件冲突，请检查大小写")
    return path


@contextmanager
def staged(path):
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".tenon-ide-", delete=False) as out:
        temp = Path(out.name)
        try:
            yield out
        finally:
            temp.unlink(missing_ok=True)


def flush(out, mode=0o644):
    out.flush()
    os.fchmod(out.fileno(), mode)
    os.fsync(out.fileno())


def create(root, name, text=None, stream=None, size=None, folder=False, binary=False):
    path = destination(root, name, folder)
    if folder:
        path.mkdir()
    else:
        with staged(path) as out:
            if stream is not None:
                if not 0 <= size <= UPLOAD_LIMIT:
                    raise ValueError("单个文件不能超过 128 MiB")
                left = size
                while left:
                    chunk = stream.read(min(left, 262144))
                    if not chunk:
                        raise ValueError("文件传输中断")
                    out.write(chunk)
                    left -= len(chunk)
            elif kind(path) in TEXT:
                out.write(encode(text))
            else:
                raise ValueError("请导入有效的资源文件")
            flush(out)
            if stream is not None and kind(path) in TEXT and not binary:
                if size <= 4 << 20:
                    out.seek(0)
                    encode(out.read().decode("utf-8"))
            os.link(out.name, path)
    return item(path, name)


def require(path, prior, name):
    if path.is_symlink() or path.resolve() != path or not path.is_file() or read(path) != prior:
        raise Busy(f"文件已被外部修改，请先比较版本 · {name}")


def save(root, changes, *, finish=None):
    if not isinstance(changes, list) or not 1 <= len(changes) <= 128:
        raise ValueError("请一次保存 1 至 128 个文件")
    files = {}
    for change in changes:
        if not isinstance(change, dict):
            raise ValueError("需要文档和版本号")
        name = change.get("path")
        path = locate(root, name)
        prior = read(path)
        if name in files:
            raise ValueError(f"重复的文件 {name}")
        if change.get("revision") != digest(prior):
            raise Busy(f"文件已被外部修改，请先比较版本 · {name}")
        files[name] = path, prior, encode(change.get("text"), prior)
    with ExitStack() as temps:
        ready, committed = {}, []
        for name, (path, prior, data) in files.items():
            if prior == data:
                continue
            mode = stat.S_IMODE(path.stat().st_mode) & 0o777
            out, backup = (temps.enter_context(staged(path)) for _ in range(2))
            for target, content in ((out, data), (backup, prior)):
                target.write(content)
                flush(target, mode)
            ready[name] = out.name, backup.name
        for name in ready:
            history.remember(root, name, files[name][1])
        try:
            for name, (temp, _) in ready.items():
                path, prior, data = files[name]
                require(path, prior, name)
                os.replace(temp, path)
                committed.append(name)
            if finish:
                return finish()
        except BaseException:
            for name in reversed(committed):
                path, _, data = files[name]
                if not path.is_symlink() and path.is_file() and read(path) == data:
                    os.replace(ready[name][1], path)
            raise
    return [{**item(p, n), "revision": digest(data)} for n, (p, _, data) in files.items()]


def operation(project, command, data):
    root = project.root
    name = data.get("path")
    if command == "save":
        from .coedit import save as shared_save
        return shared_save(project, data.get("files"))
    if command == "restore":
        return history.restore(root, data.get("id"))
    directory = data.get("folder") is True
    if command == "create":
        return create(root, name, data.get("text", ""), folder=directory)
    path = locate(root, name, folder=directory)
    if command == "trash":
        if directory and data.get("preview") is True:
            return history.inspect_folder(path, name)

        def included(value):
            return value == name or (directory and value.startswith(name + "/"))

        graph = Graph(project.app, root, root / "assets").scan()
        refs = {e["from"] for e in graph["edges"] if included(e["to"]) and not included(e["from"])}
        if directory:
            refs.update(modules.users_of_folder(root, name))
        elif kind(path) == "script":
            refs.update(modules.imported_by(root, name))
        if refs:
            raise ValueError("文件仍被引用，请先移除引用 · " + "、".join(sorted(refs)[:6]))
        return history.discard(root, path, name, data.get("stamp"), data.get("revision"))
    dest = data.get("destination")
    new = destination(root, dest, directory)
    if not directory and (path.suffix != new.suffix or kind(path) != kind(new)):
        raise ValueError("请保留原有文件类型")
    if command == "duplicate" and not directory:
        if kind(path) == "scene":
            from .scene import copy_level
            return create(root, dest, copy_level(project, path, new))
        with path.open("rb") as source:
            return create(root, dest, stream=source, size=path.stat().st_size, binary=True)
    if command == "rename" and name not in {"bid.mod", "main.bid"}:
        if path.relative_to(root).parts[0] in {"assets", "sources", "prefabs"}:
            raise ValueError("资源重命名需要先检查引用")
        if not directory and kind(path) == "script":
            return modules.rename(root, path, new, data, save, require)
        if not directory and kind(path) == "scene":
            from .scene import copy_level
            if stamp(path) != data.get("stamp"):
                raise Busy("场景已更改，请刷新后再试")
            result = create(root, dest, copy_level(project, path, new))
            path.unlink()
            return result
        if directory:
            if any(path.iterdir()):
                raise ValueError("只允许直接重命名空目录")
            new.mkdir()
            path.rmdir()
        else:
            if stamp(path) != data.get("stamp"):
                raise Busy("文件已更改，请刷新后再试")
            os.link(path, new)
            path.unlink()
        return item(new, dest)
    raise ValueError("不支持此文件操作")
