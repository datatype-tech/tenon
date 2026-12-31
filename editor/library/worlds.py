"""Build region dependency lists from actual level and glTF references."""
from collections import defaultdict
import json
import os
import tempfile
from pathlib import Path

from .carry import validate as carry_records
from .dependencies import read
from .partitions import check, entries, expand, validate
from .document import local

SUPPORTED = {".png", ".jpg", ".jpeg", ".glb", ".gltf", ".bin", ".tgi", ".hdr"}


def parse(file):
    if file.suffix == ".tnw" and file.stat().st_size > 2**20:
        raise ValueError("World manifest exceeds 1 MiB")
    data = json.loads(read(file))
    cells = data.get("regions") if isinstance(data, dict) else None
    if (not isinstance(cells, list) or not 1 <= len(cells) <= 1024 or type(data.get("version")) is not int or data["version"] != 1 or
            any(not isinstance(row, dict) for row in cells)):
        raise ValueError("Expected world version 1 with 1–1024 regions")
    for field, default, low, high in (("budget_kib", 32768, 64, 524288), ("blocks", 4, 1, 256),
                                      ("models_kib", 0, 0, 262144),
                                      ("prepare", 0, 0, 1024), ("prepare_ms", 0, 0, 1000),
                                      ("lookahead", 2, 0, 60)):
        n = data.get(field, default)
        if (type(n) not in (int, float) or not low <= n <= high or
                (field not in ("lookahead", "prepare_ms") and int(n) != n)):
            raise ValueError(f"Invalid {field}")
    if data.get("prepare_ms") and not data.get("prepare"):
        raise ValueError("prepare_ms needs a positive prepare")
    carry_records(data.get("carry", []))
    return data


def layout(graph, file):
    # A world source can contain near/far prototypes outside the compiled
    # selection. Keep its references visible in the editor and asset packs.
    try:
        data = json.loads(read(file))
    except ValueError:
        return
    rows = data.get("regions") if isinstance(data, dict) else None
    if (not isinstance(rows, list) or not rows or data.get("version") != 1 or
            not all(isinstance(row, dict) and isinstance(row.get("name"), str)
                    and str(row.get("level")).endswith(".tnm") for row in rows)):
        return
    if len(rows) > 1024:
        raise ValueError("Expected a maximum of 1024 regions")
    graph.nodes[graph.node(file)]["layout"] = True
    for item in entries(data.get("tiles", []), True):
        for field in ("level", "far"):
            if field in item:
                graph.link(file, local(file.parent, file.parent, item[field]),
                           "tiles." + field, name=item["name"])
    for row in rows:
        for item in [row, *entries(row.get("layers", []))]:
            graph.link(file, local(file.parent, file.parent, item["level"]),
                       "regions.level", name=item["name"])


def index(graph, file):
    data = parse(file)
    if "tiles" in data or "margin" in data:
        raise ValueError("Run tenon assets --world to compile tiles")
    names, rows, unique = set(), [], set()
    budget = data.get("budget_kib", 32768) * 1024
    for i, row in enumerate(data["regions"]):
        x, z, radius = check(row)
        if row["name"] in names:
            raise ValueError(f'Duplicate region {row["name"]}')
        names.add(row["name"])
        if not isinstance(row.get("files"), list):
            raise ValueError("A generated .tnw needs a files array for every region")
        layers = []
        for item in entries(row.get("layers", [])):
            level = local(file.parent, file.parent, item["level"])
            graph.link(file, level, f"regions[{i}].layers", name=item["name"])
            layers.append(dict(name=item["name"], level=graph.key(level), pos=item.get("pos", [0, 0, 0])))
        assets = [local(file.parent, file.parent, value) for value in [row.get("level"), *row["files"]]]
        if (assets[0].suffix != ".tnm" or len(row["files"]) > 8192 or
                any(p.suffix not in SUPPORTED for p in assets[1:])):
            raise ValueError(f'Invalid files in {row["name"]}')
        for asset in assets:
            graph.link(file, asset, f"regions[{i}]", name=row["name"])
        files = sorted({graph.key(item) for item in assets[1:]})
        unique.update(files)
        if len(unique) > 8192:
            raise ValueError("A world can contain up to 8192 distinct payload files")
        total = sum(graph.nodes[key]["size"] for key in files)
        if total > budget:
            graph.problem(file, f'{row["name"]} needs {(total+1023)//1024} KiB · budget {budget//1024} KiB')
        rows.append(dict(name=row["name"], x=x, z=z, radius=radius, level=graph.key(assets[0]),
                         layers=layers, files=files, bytes=total))
    result = dict(budget=budget, blocks=data.get("blocks", 4), regions=rows)
    if data.get("carry"):
        result["carry"] = carry_records(data["carry"])
    graph.nodes[graph.node(file)]["world"] = result


def audit(graph):
    for node in graph.nodes.values():
        if "world" not in node:
            continue
        for cell in node["world"]["regions"]:
            try:
                validate(graph.layouts, cell["level"], [(l["name"], l["level"]) for l in cell["layers"]])
            except ValueError as error:
                graph.problem(graph.root / node["id"], error)


def write(root, data, source, output, layouts):
    assets = root / "assets"
    template = source.resolve(strict=True)
    target = output.resolve()
    if (assets not in template.parents or template.parent != target.parent or template == target or
            target.suffix != ".tnw" or source.is_symlink() or output.is_symlink()):
        raise ValueError("Use distinct input and .tnw output files in the same project assets directory")
    problem = {row["file"]: row["detail"] for row in data["issues"] if row["level"] == "error"}
    nodes = {row["id"]: row for row in data["nodes"]}
    refs = defaultdict(set)
    for edge in data["edges"]:
        if edge["from"] != edge["to"] and edge["field"] not in ("prefab", "recipe", "import") and not edge["to"].startswith("sdk/"):
            refs[edge["from"]].add(edge["to"])
    world = parse(template)
    # Check both authored levels, even if no currently active region selects
    # a particular distance band. An unselected level consumes no payload.
    for tile in expand(world):
        for field in ("level", "far"):
            if field not in tile:
                continue
            key = local(template.parent, template.parent, tile[field]).relative_to(root).as_posix()
            if key not in nodes or nodes[key]["missing"] or key in problem:
                raise ValueError(f"{key} · {problem.get(key, 'missing')}")
    names, unique = set(), set()
    for row in world["regions"]:
        name = row.get("name")
        if not isinstance(name, str) or not name or name in names:
            raise ValueError("Expected a unique region name")
        names.add(name)
        main = local(template.parent, template.parent, row.get("level"))
        levels = {main}
        layers = []
        for item in row.get("layers", []):
            level = local(template.parent, template.parent, item["level"])
            layers.append((item["name"], level.relative_to(root).as_posix()))
            levels.add(level)
        validate(layouts, main.relative_to(root).as_posix(), layers)
        if any(level.suffix != ".tnm" for level in levels):
            raise ValueError("A region must name a level")
        work = [level.relative_to(root).as_posix() for level in levels]
        sources, visited = set(), set()
        while work:
            key = work.pop()
            if key in visited:
                continue
            visited.add(key)
            if key not in nodes or nodes[key]["missing"] or key in problem:
                raise ValueError(f"{key} · {problem.get(key, 'missing')}")
            path = root / key
            if path.suffix in (".tvg", ".tvt"):
                continue  # streamed independently with embedded coarse data
            if path.name.endswith((".material.json", ".terrain.json", ".tnfx")):
                work.extend(refs[key] - visited)  # embedded text can still refer to a streamed map
                continue
            if path not in levels:
                if path.suffix not in SUPPORTED or template.parent not in path.parents:
                    raise ValueError(f"Unsupported world file {key}")
                sources.add(path.relative_to(template.parent).as_posix())
            work.extend(refs[key] - visited)
        unique.update(sources)
        if len(unique) > 8192:
            raise ValueError("A world can contain up to 8192 distinct payload files")
        row["files"] = sorted(sources)
        size = sum((template.parent / item).stat().st_size for item in sources)
        if size > world.get("budget_kib", 32768) * 1024:
            raise ValueError(f"{name} needs at least {(size + 1023)//1024} KiB")
    raw = (json.dumps(world, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode()
    if len(raw) > 2**20:
        raw = (json.dumps(world, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n").encode()
    if len(raw) > 2**20:
        raise ValueError("World manifest exceeds 1 MiB")
    with tempfile.TemporaryDirectory(dir=output.parent, prefix=".tenon-world-") as folder:
        draft = Path(folder) / "world.tnw"
        draft.write_bytes(raw)
        if output.is_file():
            draft.chmod(output.stat().st_mode & 0o777)
        os.replace(draft, output)
