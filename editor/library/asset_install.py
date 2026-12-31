"""Preview a pack inside a linked copy of a project, then publish only the named additions."""
from collections import Counter, defaultdict
from contextlib import suppress
from hashlib import sha256
import os
from pathlib import Path

from .asset_zip import encode
from .document import local
from .graph import Graph
from .move_files import identity, snapshot
from .move_tree import key
from .moves import targets
from .recipes import checksum


def check_paths(root, names):
    listings = {}
    for name in names:
        path = root
        for part in Path(name).parts:
            if not path.exists():
                break
            if not path.is_dir():
                raise ValueError(f"目标已有同名文件 {path.name}")
            if path not in listings:
                entries = listings[path] = defaultdict(set)
                for p in path.iterdir():
                    entries[key(p.name)].add(p.name)
            if listings[path].get(key(part), set()) - {part}:
                raise ValueError(f"目标存在大小写或字符规范冲突 {name}")
            path = path / part
            if path.is_symlink():
                raise ValueError(f"目标不能是符号链接 {name}")


def extend(draft, name, entries):
    path = draft / name
    raw = path.read_bytes() if path.exists() else b""
    existing = {s.strip() for s in raw.decode("utf-8-sig").splitlines()}
    missing = sorted(set(entries) - existing)
    if not missing:
        return False
    # The draft shares unchanged inodes with the project. Always detach first.
    path.unlink(missing_ok=True)
    gap = b"\n" if raw and not raw.endswith(b"\n") else b""
    path.write_bytes(raw + gap + ("\n".join(missing) + "\n").encode())
    return True


def audit(app, root):
    report = Graph(app, root, root / "assets").scan()
    errors = Counter((i["file"], i["detail"]) for i in report["issues"] if i["level"] == "error")
    return errors, targets(report["edges"])


def publish(root, draft, add, update, initial):
    created, installed = [], []
    try:
        for name in [*add, *update]:
            path = local(root, root, name)
            parent = root
            for part in Path(name).parts[:-1]:
                parent /= part
                if not parent.exists():
                    parent.mkdir()
                    created.append(parent)
            staged = draft / name
            old = initial.get(Path(name))
            backup = None
            if old is not None:
                if identity(path) != old:
                    raise ValueError(f"导入期间清单已改变 {name}")
                backup = draft.parent / ("prior-" + str(len(installed)))
                os.link(path, backup)
                staged.chmod(old[2] & 0o777)
            expected = identity(staged)
            if backup is None:
                os.link(staged, path)  # never replace an asset
            else:
                os.replace(staged, path)
            installed.append((path, expected, backup))
    except BaseException:
        for path, expected, backup in reversed(installed):
            if path.is_symlink() or not path.exists() or identity(path) != expected:
                continue
            if backup is None:
                path.unlink()
            else:
                os.replace(backup, path)
        for directory in reversed(created):
            with suppress(OSError):
                directory.rmdir()
        raise


def prepare(app, root, stage, source, data, preview, revision):
    draft = stage / "draft"
    initial = snapshot(root)
    stamp = sha256(encode([data, sorted((str(path), meta) for path, meta in initial.items())])).hexdigest()
    if revision is not None and stamp != revision:
        raise ValueError("预览后目标项目或资源包已变化。请重新预览。")
    configs = ["tenon.assets", "tenon.stream"]
    if "rules" in data:
        configs.extend(["tenon.imports", "tenon.imports.lock"])
    check_paths(root, [*data["files"], *configs])
    for relative in initial:
        dest = draft / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        os.link(root / relative, dest)
    add, reuse, update = [], [], []
    for name, item in sorted(data["files"].items()):
        path = local(root, root, name)
        if path.exists():
            if checksum(path) != item["sha256"]:
                raise ValueError(f"目标已有同名文件且内容不同，未覆盖 {name}")
            reuse.append(name)
        else:
            dest = draft / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            os.link(source / name, dest)
            add.append(name)
    # An absent SDK list selects built-ins automatically. Do not narrow it.
    for name, values in (("tenon.assets", data["sdk"]), ("tenon.stream", data["stream"])):
        if name == "tenon.assets" and not (root / name).exists():
            continue
        if extend(draft, name, values):
            update.append(name)
    if "rules" in data:
        from .asset_recipes import merge
        merge(root, draft, source, data, update)
    prior, before = audit(app, root)
    after, edges = audit(app, draft)
    if after - prior:
        path, detail = next(iter(after - prior))
        raise ValueError(f"导入会产生无效引用 {path} · {detail}")
    if before - edges:
        src, dst, field, *_ = next(iter(before - edges))
        raise ValueError(f"导入将改变已有引用 {src} · {field} → {dst}")
    if initial != snapshot(root):
        raise ValueError("目标项目在导入期间发生变化，请重新预览。")
    if not preview:
        publish(root, draft, add, update, initial)
    return dict(preview=preview, roots=data["roots"], revision=stamp, add=add, reuse=reuse, update=update,
                rules=data.get("rules", []), size=sum(data["files"][p]["size"] for p in add))
