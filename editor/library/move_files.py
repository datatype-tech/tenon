"""Copy-on-write project view for relocations. Never edit a linked file in place."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import stat
import tempfile

from .document import local
from .graph import files
from .move_tree import inventory, paths
from .recipes import checksum, MANIFEST, RECEIPT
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
        self.tree = inventory(root / self.old)
        self.directory = stat.S_ISDIR(self.tree[Path()][2])
        self.sources = sorted(self.old / rel for rel, data in self.tree.items() if stat.S_ISREG(data[2]))
        self.directories = sorted(rel for rel, data in self.tree.items() if stat.S_ISDIR(data[2]))
        self.lookup = set(self.sources)
        self.basenames = {p.name for p in self.sources}
        if any(self.start.get(name) != self.tree[name.relative_to(self.old)] for name in self.sources):
            raise ValueError("资源不在可索引的项目目录内。")
        for rel in self.directories:
            (self.work / self.new / rel).mkdir(parents=True, exist_ok=True)
        for name in self.start:
            target = self.work / self.after(name)
            target.parent.mkdir(parents=True, exist_ok=True)
            os.link(root / name, target)

    def after(self, name):
        if self.old == name or self.old in name.parents:
            return self.new / name.relative_to(self.old)
        return name

    def relative(self, owner, value):
        base = self.root / owner.parts[0]
        target = local(base, self.root / owner.parent, value).relative_to(self.root)
        parent = self.after(owner).parent
        after = self.after(target)
        if Path(os.path.normpath(parent / value)) == after:
            return value
        return os.path.relpath(after, parent).replace(os.sep, "/")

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
        if any(self.after(p) not in end for p in self.sources):
            raise ValueError("草稿缺少部分源文件，已取消移动。")
        checks = [(str(name), checksum(self.root / name), checksum(self.work / name))
                  for name in [*self.sources, *self.changed]]
        dirs = [(str(name), self.tree[name][2]) for name in self.directories]
        payload = json.dumps([str(self.old), str(self.new), dirs, checks, literals], ensure_ascii=False).encode()
        return dict(source=str(self.old), destination=str(self.new), literals=literals,
                    directory=self.directory, moved=len(self.sources),
                    files=[str(name) for name in self.changed],
                    revision=hashlib.sha256(payload).hexdigest())

    def apply(self):
        source = local(self.root, self.root, str(self.old))
        if snapshot(self.root) != self.start or inventory(source) != self.tree:
            raise ValueError("检查期间文件已变更，请重新预览。")
        paths(self.root, str(self.old), str(self.new))
        # Link the new asset first. Repoint the references, then drop the old
        # name. Preserve original inodes through any ordinary write failure.
        done, created = [], []
        saved = self.work.parent / "source.old"
        try:
            # Install a complete directory in one rename. Reserve the destination
            # exclusively so an existing directory cannot be silently replaced.
            rest = [p for p in self.changed if p != self.new and self.new not in p.parents]
            for n, name in enumerate([self.new, *rest]):
                path = local(self.root, self.root, str(name))
                for parent in reversed(path.parents):
                    if self.root in parent.parents and not parent.exists():
                        parent.mkdir()
                        created.append(parent)
                backup = None
                if name == self.new and self.directory:
                    path.mkdir()
                    created.append(path)
                    for rel in reversed(self.directories):
                        (self.work / self.new / rel).chmod(stat.S_IMODE(self.tree[rel][2]))
                    os.replace(self.work / self.new, path)
                elif name in self.start:
                    if identity(path) != self.start[name]:
                        raise ValueError(f"文件已变更 {name}")
                    backup = self.work.parent / f"{n}.old"
                    os.link(path, backup)
                    os.replace(self.work / name, path)
                else:
                    os.link(self.work / name, path)
                done.append((path, backup))
            if inventory(source) != self.tree:
                raise ValueError("原资源已变更。")
            os.replace(source, saved)
            if inventory(saved) != self.tree:
                raise ValueError("移动时目录内容已变更。")
        except BaseException:
            if saved.exists():
                os.replace(saved, self.root / self.old)
            for path, backup in reversed(done):
                if self.directory and path == self.root / self.new:
                    os.replace(path, self.work / self.new)
                elif backup:
                    os.replace(backup, path)
                else:
                    path.unlink()
            for folder in reversed(created):
                if folder.is_dir() and not any(folder.iterdir()):
                    folder.rmdir()
            raise
