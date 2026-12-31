"""Plan and apply a grid build against an isolated, linked project copy."""
from hashlib import sha256
import json
import os
from pathlib import Path

from .asset_install import check_paths, extend, publish
from .carry import validate as carry_records
from .document import identifier, local
from .graph import Graph
from .grid_bake import build, run
from .grid_tiers import validate_tiers
from .move_files import snapshot, working
from .move_tree import portable
from .proxy import encode
from .recipes import checksum
from . import worlds


def settings(raw):
    limits = {"cell": (16, 0.25, 100000), "near": (8, 0, 100000), "far": (56, 0.25, 1000000),
              "ratio": (0.25, 0.01, 1), "error": (0.12, 0, 10000),
              "budget_kib": (32768, 64, 524288), "models_kib": (8192, 0, 262144)}
    if not isinstance(raw, dict) or set(raw) - limits.keys() - {"always", "stream", "tiers", "carry"}:
        raise ValueError("Unexpected grid options")
    out = {}
    for key, (default, low, high) in limits.items():
        n = raw.get(key, default)
        if type(n) not in (int, float) or not low <= n <= high or (key.endswith("_kib") and n != int(n)):
            raise ValueError(f"Expected {key} between {low} and {high}")
        out[key] = n
    if out["near"] >= out["far"]:
        raise ValueError("The far range must be greater than the near range")
    always, stream = raw.get("always", []), raw.get("stream", False)
    if not isinstance(always, list) or not isinstance(stream, bool):
        raise ValueError("Expected a list of names and a stream flag")
    tiers = validate_tiers(out, raw.get("tiers", []))
    if tiers:
        out["tiers"] = tiers
    pins = {identifier(n) for n in always}
    carry = carry_records(raw.get("carry", []), grid=True)
    if carry:
        out["carry"] = sorted(carry, key=lambda row: row["name"])
        pins.update(item["name"] for item in carry)
    return dict(out, always=sorted(pins), stream=stream)


def previous(index, source):
    """Only refresh an unchanged grid belonging to this source. Keep all other assets intact."""
    if not index.exists():
        return {}
    data = worlds.parse(index)
    grid = data.get("grid")
    if (not isinstance(grid, dict) or grid.get("source") != source.name or grid.get("version") != 1 or
            not isinstance(grid.get("files"), dict) or grid.pop("revision", "") != sha256(encode(data)).hexdigest()):
        raise ValueError(f"已有其他清单或分区经过手工修改，请使用新名称 · {index.name}")
    return grid["files"]


def stage_files(root, draft, source, target, generated, signatures):
    add, update, reuse = [], [], []
    folder = target.parent
    for item in sorted(generated.iterdir()):
        dest = folder / item.name
        name = dest.relative_to(root).as_posix()
        stamp = checksum(item)
        if dest == source:
            raise ValueError(f"Generated path coincides with source: {name}")
        if dest.exists():
            current = checksum(dest)
            if current == stamp:
                reuse.append(name)
                signatures[item.name] = stamp
                continue
            if current != signatures.get(item.name):
                raise ValueError(f"不会覆盖已有或手工修改的文件 · {name}")
            update.append(name)
            (draft / name).unlink()
        else:
            add.append(name)
        os.link(item, draft / name)
        signatures[item.name] = stamp
    return add, update, reuse


def manifest(app, draft, name, info, layout):
    target = draft / name
    target.unlink(missing_ok=True)
    template = target.with_name(".grid-source.json")
    template.write_bytes(encode(layout))
    graph = Graph(app, draft, draft / "assets")
    worlds.write(draft, graph.scan(), template, target, graph.layouts)
    data = dict(worlds.parse(target), grid=info)
    info["revision"] = sha256(encode(data)).hexdigest()
    raw = encode(data) + b"\n"
    if len(raw) > 1 << 20:
        raise ValueError("World manifest exceeds 1 MiB. Increase cell size or reduce far range.")
    target.write_bytes(raw)
    return data


def bake(app, root, source, target, options, *, preview=False, revision=None):
    """Validate, render, and commit as one operation shared by the CLI and project editor."""
    options = settings(options)
    root = root.resolve(strict=True)
    assets = root / "assets"
    src = local(assets, assets, Path(source).absolute().relative_to(assets).as_posix())
    dest = local(assets, assets, Path(target).absolute().relative_to(assets).as_posix())
    if src.parent != dest.parent or src.suffix != ".tnm" or dest.suffix != ".tnw":
        raise ValueError("Use a .tnm and a .tnw in the same assets directory")
    identifier(dest.stem)
    portable(dest.name)
    name = dest.relative_to(root).as_posix()
    with working(root) as work:
        initial = snapshot(root)
        stamp = sha256(encode([str(src.relative_to(root)), name, options,
                               sorted((str(k), v) for k, v in initial.items())])).hexdigest()
        if revision is not None and revision != stamp:
            raise ValueError("预览后工程或参数已改变，请重新生成预览")
        signatures = previous(dest, src)
        if src.relative_to(root) not in initial:
            raise ValueError("The source must be an indexed project level")
        draft = work / "draft"
        for entry in initial:
            (draft / entry).parent.mkdir(parents=True, exist_ok=True)
            os.link(root / entry, draft / entry)
        generated, info, layout = build(app, draft / src.relative_to(root), dest.stem, work, options)
        check_paths(root, [name, *((dest.parent / p.name).relative_to(root) for p in generated.iterdir())])
        add, update, reuse = stage_files(root, draft, src, dest, generated, signatures)
        info["files"] = signatures
        data = manifest(app, draft, name, info, layout)
        if not dest.exists():
            add.append(name)
        elif dest.read_bytes() == (draft / name).read_bytes():
            reuse.append(name)
        else:
            update.append(name)
        if options["stream"] and extend(draft, "tenon.stream", ["world "+name]):
            (update if (root / "tenon.stream").exists() else add).append("tenon.stream")
        if not preview:
            run(app, "world", draft / name)
        if snapshot(root) != initial:
            raise ValueError("生成分区期间工程已改变，未写入任何文件")
        if not preview:
            publish(root, draft, add, update, initial)
        return dict(path=name, revision=stamp, preview=preview, add=add, update=update, reuse=reuse, world=data)
