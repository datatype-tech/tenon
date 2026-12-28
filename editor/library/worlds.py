"""Build region dependency lists from actual level and glTF references."""
from collections import defaultdict
import json
import math

from .dependencies import read
from .document import local

SUPPORTED = {".png", ".jpg", ".jpeg", ".glb", ".gltf", ".bin", ".tgi", ".hdr"}


def parse(file):
    data = json.loads(read(file))
    cells = data.get("regions") if isinstance(data, dict) else None
    if (not isinstance(cells, list) or not 1 <= len(cells) <= 1024 or data.get("version") != 1 or
            any(not isinstance(row, dict) for row in cells)):
        raise ValueError("Expected world version 1 with 1–1024 regions")
    for field, default, low, high in (("budget_kib", 32768, 64, 524288), ("blocks", 4, 1, 256),
                                      ("prepare", 0, 0, 1024), ("prepare_ms", 0, 0, 1000),
                                      ("lookahead", 2, 0, 60)):
        n = data.get(field, default)
        if (type(n) not in (int, float) or not low <= n <= high or
                (field not in ("lookahead", "prepare_ms") and int(n) != n)):
            raise ValueError(f"Invalid {field}")
    if data.get("prepare_ms") and not data.get("prepare"):
        raise ValueError("prepare_ms needs a positive prepare")
    return data


def index(graph, file):
    for i, row in enumerate(parse(file)["regions"]):
        if not isinstance(row.get("files"), list):
            raise ValueError("A generated .tnw needs a files array for every region")
        for value in [row.get("level"), *row["files"]]:
            graph.link(file, local(graph.assets, file.parent, value), f"regions[{i}]", name=str(row.get("name", "")))


def write(root, data, source, output):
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
    names = set()
    for row in world["regions"]:
        name = row.get("name")
        if not isinstance(name, str) or not name or name in names:
            raise ValueError("Expected a unique region name")
        names.add(name)
        for key in ("x", "z", "radius"):
            value = row.get(key, 0)
            if (type(value) not in (int, float) or not math.isfinite(value) or
                    key == "radius" and not 0 < value <= 1e9):
                raise ValueError(f"Invalid {key} for {name}")
        level = local(template.parent, template.parent, row.get("level"))
        if level.suffix != ".tnm":
            raise ValueError("A region must name a level")
        work = [level.relative_to(root).as_posix()]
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
            if path != level:
                if path.suffix not in SUPPORTED or template.parent not in path.parents:
                    raise ValueError(f"Unsupported world file {key}")
                sources.add(path.relative_to(template.parent).as_posix())
            work.extend(refs[key] - visited)
        row["files"] = sorted(sources)
        size = sum((template.parent / item).stat().st_size for item in sources)
        if size > world.get("budget_kib", 32768) * 1024:
            raise ValueError(f"{name} needs at least {(size + 1023)//1024} KiB")
    raw = (json.dumps(world, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode()
    if len(raw) > 2**20:
        raise ValueError("World manifest exceeds 1 MiB")
    output.write_bytes(raw)
