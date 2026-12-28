"""Copy-on-write project view for relocations. Never edit a linked file in place."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import stat
import tempfile

from .document import local
from .graph import files, SKIP
from .recipes import checksum, file, MANIFEST, RECEIPT
from .store import exclusive


def snapshot(root):
    records = {}
    for directory in ("assets", "sources", "prefabs"):
        local(root, root, directory)
    for path in files(root):
        name = path.relative_to(root)
        if (name.parts[0] in {"assets", "sources", "prefabs"} or path.suffix == ".bid"
                or path.name.startswith("tenon.web.") or name.as_posix() in
                ("bid.mod", "tenon.stream", "tenon.assets", MANIFEST, RECEIPT)):
            records[name] = identity(path)
    history = local(root, root, "prefabs/.history")
    if history.is_dir():
        for path in history.glob("*.tnpf"):
            records[path.relative_to(root)] = identity(path)
    return records


def identity(path):
    meta = path.lstat()
    if not stat.S_ISREG(meta.st_mode):
        raise ValueError(f"需要常规文件 {path.name}")
    return meta.st_dev, meta.st_ino, meta.st_mode, meta.st_size, meta.st_mtime_ns


def paths(root, source, dest):
    old, new = file(root, source), file(root, dest)
    if not old.is_file() or not old.suffix or old.suffix != new.suffix:
        raise ValueError("请选择一个现有的资源文件并保留扩展名。")
    a, b = old.relative_to(root), new.relative_to(root)
    if a.parts[0] != b.parts[0]:
        raise ValueError("源文件和发布资源应保留在各自的根目录。")
    if any(part in SKIP or part.startswith("build-") for part in b.parts[1:]):
        raise ValueError("目标目录不参与引擎索引。")
    if any(c in dest for c in '<>"|?*') or dest.strip() != dest:
        raise ValueError("请使用跨平台有效的文件名。")
    cursor = root
    for part in b.parts:
        if cursor.is_dir() and any(p.name.casefold() == part.casefold() and p.name != part
                                   for p in cursor.iterdir()):
            raise ValueError(f"目标路径存在大小写冲突 {dest}")
        cursor /= part
    if new.exists():
        raise ValueError(f"目标已存在 {dest}")
    return a, b


@contextmanager
def working(root):
    with exclusive(root), tempfile.TemporaryDirectory(prefix=".tenon-move-", dir=root) as tmp:
        home = local(root, root, "prefabs")
        if home.is_dir():
            with exclusive(home):
                yield Path(tmp)
        else:
            yield Path(tmp)


class View:
    def __init__(self, root, folder, source, dest):
        self.root, self.work = root, folder / "draft"
        self.old, self.new = paths(root, source, dest)
        self.start = snapshot(root)
        if self.old not in self.start:
            raise ValueError("资源不在可索引的项目目录内。")
        for name in self.start:
            target = self.work / self.after(name)
            target.parent.mkdir(parents=True, exist_ok=True)
            os.link(root / name, target)

    def after(self, name):
        return self.new if name == self.old else name

    def relative(self, owner, value):
        base = self.root / owner.parts[0]
        target = local(base, self.root / owner.parent, value).relative_to(self.root)
        parent = self.after(owner).parent
        if target != self.old and parent == owner.parent:
            return value
        return os.path.relpath(self.after(target), parent).replace(os.sep, "/")

    def write(self, name, content):
        target = self.work / name
        target.parent.mkdir(parents=True, exist_ok=True)
        mode = None
        if target.exists():
            original = target.read_bytes()
            if (name.suffix.lower() in (".bid", ".tnm", ".gltf", ".tnw", ".json") or
                    name.name.startswith("tenon.web.") or name.name == "tenon.stream"):
                if original.startswith(b"\xef\xbb\xbf") and not content.startswith(b"\xef\xbb\xbf"):
                    content = original[:3] + content
            if original == content:
                return
            mode = stat.S_IMODE(target.stat().st_mode)
            target.unlink()
        with target.open("xb") as stream:
            stream.write(content)
        if mode is not None:
            target.chmod(mode)

    def summary(self, literals):
        end = snapshot(self.work)
        self.changed = sorted(name for name in end if end[name] != self.start.get(name))
        checks = [(str(name), checksum(self.root / name), checksum(self.work / name))
                  for name in [self.old, *self.changed]]
        payload = json.dumps([checks, literals], ensure_ascii=False).encode()
        return dict(source=str(self.old), destination=str(self.new), literals=literals,
                    files=[str(name) for name in self.changed],
                    revision=hashlib.sha256(payload).hexdigest())

    def apply(self):
        if snapshot(self.root) != self.start:
            raise ValueError("检查期间文件已变更，请重新预览。")
        # Link the new asset first. Repoint the references, then drop the old
        # name. Preserve original inodes through any ordinary write failure.
        done, created = [], []
        saved = self.work.parent / "source.old"
        try:
            for n, name in enumerate([self.new, *(p for p in self.changed if p != self.new)]):
                path = local(self.root, self.root, str(name))
                for parent in reversed(path.parents):
                    if self.root in parent.parents and not parent.exists():
                        parent.mkdir()
                        created.append(parent)
                backup = None
                if name in self.start:
                    if identity(path) != self.start[name]:
                        raise ValueError(f"文件已变更 {name}")
                    backup = self.work.parent / f"{n}.old"
                    os.link(path, backup)
                    os.replace(self.work / name, path)
                else:
                    os.link(self.work / name, path)
                done.append((path, backup))
            original = local(self.root, self.root, str(self.old))
            if identity(original) != self.start[self.old]:
                raise ValueError("原资源已变更。")
            os.replace(original, saved)
        except BaseException:
            if saved.exists():
                os.replace(saved, self.root / self.old)
            for path, backup in reversed(done):
                if backup:
                    os.replace(backup, path)
                else:
                    path.unlink()
            for folder in reversed(created):
                if folder.is_dir() and not any(folder.iterdir()):
                    folder.rmdir()
            raise
