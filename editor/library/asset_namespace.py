"""Rebase a validated archive inside its staging area before inspecting the target."""
import os
from pathlib import Path

from . import asset_zip
from .document import identifier
from .move_files import View
from .move_templates import Templates
from .move_tree import portable
from .recipes import checksum


class ScopedAssets(View):
    """Only the two roots and prefab keys move. Relative model and level paths stay valid."""
    def __init__(self, root, names, prefix):
        self.root, self.work = root, root.parent / "scoped"
        self.prefix = identifier(prefix)
        portable(self.prefix)
        self.start = set(map(Path, names))
        for item in self.start:
            if item.parent == Path("prefabs/.history"):
                continue  # Templates reconstructs each reachable historical revision.
            name = self.after(item)
            asset_zip.asset(name.as_posix(), author=True)
            dest = self.work / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            os.link(root / item, dest)

    def after(self, name):
        if name.parts[0] in ("assets", "sources"):
            return Path(name.parts[0]) / self.prefix / name.relative_to(name.parts[0])
        if name.parent == Path("prefabs"):
            return name.with_name(self.prefix+"_"+name.name)
        return name


def rebase(app, source, data, prefix):
    scope = ScopedAssets(source, data["files"], prefix)
    # Mark only the temporary source directory as a project for Store.locations.
    # No project code or archive-supplied project configuration is loaded.
    (source / "bid.mod").touch(exist_ok=False)
    Templates(scope, app).run()

    def path(name):
        return scope.after(Path(name)).as_posix()

    def stream(entry):
        return ("world " if entry.startswith("world ") else "") + path(entry.removeprefix("world "))

    new = dict(data, roots=sorted(map(path, data["roots"])), stream=sorted(map(stream, data["stream"])))
    if "rules" in data:
        new["rules"] = [dict(r, source=path(r["source"]), output=path(r["output"])) for r in data["rules"]]
    records = {}
    budget = asset_zip.LIMIT
    for item in scope.work.rglob("*"):
        if not item.is_file():
            continue
        size = item.stat().st_size
        budget -= size
        if budget < 0:
            raise ValueError("加前缀后的资源包超过 1 GiB。")
        records[item.relative_to(scope.work).as_posix()] = dict(size=size, sha256=checksum(item))
    asset_zip.paths(records, author="rules" in data)
    new["files"] = records
    if len(asset_zip.encode(new)) > asset_zip.MANIFEST_BYTES:
        raise ValueError("加前缀后的资源包清单超过 4 MiB。")
    return scope.work, new
