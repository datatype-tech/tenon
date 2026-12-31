"""Create branch checkpoints and export only the chosen saved project changes."""
import json
import zipfile

from ide import files, history
from . import packet, storage


def survey(root):
    storage.project(root)
    items = {i["path"]: i for i in files.tree(root) if i["kind"] != "dir"}
    storage.unique(items)
    return items


def checkpoint(root, label):
    """Keep small text ancestors for three-way merge. Store only digests for large assets."""
    base = packet.Bundle("base", label)
    for name, item in survey(root).items():
        path = files.locate(root, name)
        digest = storage.revision(path)
        if digest is None:
            raise ValueError(f"文件已移走 · {name}")
        if item["editable"]:
            base.include(storage.load(path, digest))
        base.rows[name] = None, digest
    return base


def create(root, label):
    base = checkpoint(root, label)
    key = history.token()
    base.write(storage.shelf(root, "base") / key)
    return {"id": key, "label": base.label, "count": len(base.rows)}


def baseline(root, key):
    return packet.read(storage.record(root, "base", key), "base")


def records(root):
    def group(role):
        result = []
        for path in sorted(storage.shelf(root, role).iterdir(), reverse=True):
            if not history.valid(path.name) or path.is_symlink() or not path.is_file():
                continue
            try:
                with zipfile.ZipFile(path) as archive:
                    if archive.getinfo(packet.INDEX).file_size > packet.MAX_INDEX:
                        continue
                    index = json.loads(archive.read(packet.INDEX).decode("utf-8"))
                    result.append({"id": path.name, "label": packet.title(index["label"]),
                                   "time": int(path.name.split("-")[0]) // 10**6,
                                   "size": path.stat().st_size, "count": len(index["files"])})
            except (ValueError, KeyError, TypeError, zipfile.BadZipFile, RuntimeError):
                continue
        return result
    return {k: group(k) for k in ("base", "undo", "inbox")}


def status(root, base):
    here, cache, changes = survey(root), {}, []
    for name in sorted(base.rows.keys() | here.keys()):
        path = storage.locate(root, name, cache)
        old = base.rows.get(name, (None, None))[1]
        new = storage.revision(path)
        if new != old:
            changes.append({"path": name, "old": old, "new": new, "size": here.get(name, {}).get("size", 0),
                            "action": "add" if old is None else "delete" if new is None else "edit"})
    return {"files": changes, "version": files.digest(packet.encode(changes))}


def export(root, base, label, selection=None, expected=None):
    info = status(root, base)
    if expected is not None and info["version"] != expected:
        raise storage.Busy("选择后工程又有更改，请重新查看差异")
    if selection is not None:
        if not isinstance(selection, list) or not selection or not all(isinstance(p, str) for p in selection):
            raise ValueError("请至少选择一个变化的文件")
        selection = set(selection)
    result = packet.Bundle("change", label)
    for entry in info["files"]:
        name, old, new = entry["path"], entry["old"], entry["new"]
        if selection is not None and name not in selection:
            continue
        if old in base.payload:
            result.include(base.payload[old])
        if new is not None:
            result.include(storage.load(files.locate(root, name), new))
        result.rows[name] = old, new
    if selection is not None and result.rows.keys() != selection:
        raise ValueError("选择的文件已不在变化列表中")
    result.check()
    return result
