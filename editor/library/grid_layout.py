"""Assign complete static TML hierarchies to grid cells by their rendered world bounds."""
from collections import defaultdict
from dataclasses import dataclass, field
import math

from .dependencies import SDK, builtin, model_document
from .document import MATERIALS, local, splice

STATIC = {"box", "cube", "sphere", "torus", "plane", "triangle", "bevel", "cylinder",
          "ring", "group", "model", "material"}


def coordinate(value, size):
    return math.floor(value/size + 0.5)


def code(x, z):
    return "".join(("N" if value < 0 else "P") + str(abs(value)) for value in (x, z))


@dataclass
class Cell:
    name: str
    roots: list = field(default_factory=list)
    required: set = field(default_factory=set)
    parts: list = field(default_factory=list)
    lo: list = field(default_factory=lambda: [math.inf]*3)
    hi: list = field(default_factory=lambda: [-math.inf]*3)
    triangles: int = 0
    grid: tuple = (0, 0)

    def add(self, name, refs, parts, scene):
        self.roots.append(name)
        self.required.update(refs)
        self.parts.extend(parts)
        for part in parts:
            attrib = scene["accessors"][part["attributes"]["POSITION"]]
            self.triangles += attrib["count"]//3
            self.lo = list(map(min, self.lo, attrib["min"]))
            self.hi = list(map(max, self.hi, attrib["max"]))

    def distance(self, x, z):
        dx = max(0, self.lo[0]-x, x-self.hi[0])
        dz = max(0, self.lo[2]-z, z-self.hi[2])
        return math.hypot(dx, dz)


def animated(base, props, models):
    """A model with a rig, clips or morph targets must keep its identity at any distance."""
    src = props.get("src")
    if not isinstance(src, str) or not src:
        return True
    if src.startswith("builtin:"):
        path = local(SDK, SDK, builtin(src, props.get("lod", 0)))
    else:
        path = local(base, base, src)
    if path not in models:
        data = model_document(path)
        models[path] = bool(data.get("skins") or data.get("animations") or
                            any(p.get("targets") for mesh in data.get("meshes", [])
                                for p in mesh.get("primitives", [])))
    return models[path]


def static_groups(doc, always, base):
    """Pin live objects and cross-root references. Independent surface definitions may be copied."""
    owner, fixed, refs, models = {}, set(), defaultdict(set), {}
    for node in doc.nodes.values():
        name, parent = node["name"], node["parent"]
        owner[name] = name if parent in ("", "Game") else owner[parent]
    parents = {row["parent"] for row in doc.nodes.values()}
    surfaces = {k for k, v in doc.nodes.items() if v["parent"] == "Game"
                and v["values"].get("type") == "material" and k not in parents
                and not any(isinstance(x, str) and x.startswith("$") for x in v["values"].values())}
    for name in always:
        if name not in owner:
            raise ValueError(f"Unknown always-loaded entity {name}")
        fixed.add(owner[name])
    for name, row in doc.nodes.items():
        root = owner[name]
        props = row["values"]
        kind = props.get("type", "group")
        if (kind not in STATIC or props.get("mesh", "group") not in STATIC or
                props.get("bake") is False or name in doc.links or "clip" in props or
                kind == "model" and animated(base, props, models)):
            fixed.add(root)
        for key, text in props.items():
            if not isinstance(text, str):
                continue
            if key in MATERIALS and text in surfaces:
                refs[root].add(text)
                continue
            target = text[1:] if text.startswith("$") else text if key in MATERIALS else ""
            if target in owner and owner[target] != root:
                fixed.update((root, owner[target]))
    # Keep every referenced declaration in the fragment. A pair can borrow maps reciprocally.
    for root in tuple(refs):
        required = refs[root]
        stack = list(required)
        while stack:
            name = stack.pop()
            if name in fixed:
                fixed.add(root)
            for source in refs.get(name, ()):
                if source not in required:
                    required.add(source)
                    stack.append(source)
    return owner, fixed, refs


def split(doc, snapshot, scene, size, always, base):
    owner, fixed, refs = static_groups(doc, always, base)
    # Expanded glTF nodes follow the declaration handles. Use the actual object IDs, even
    # for multiple primitives and repeated instances of the same source file.
    by_handle, by_id = {}, {}
    for entity in snapshot["entities"]:
        handle = entity["handle"]
        root = owner[entity["name"]] if handle < snapshot["declarations"] else by_handle[entity["parent"]]
        by_handle[handle] = root
        if entity["objectId"]:
            by_id[entity["objectId"]] = root
    groups = defaultdict(list)
    for mesh in scene["meshes"]:
        root = by_id.get(int(mesh["name"].split("_")[1]))
        if root and root not in fixed:
            groups[root].extend(mesh["primitives"])
    cells, removal = {}, []
    for name, parts in groups.items():
        bounds = Cell("")
        bounds.add(name, (), parts, scene)
        # A plaza or a long wall touching many cells is cheaper and safer to keep resident.
        if any(bounds.hi[k]-bounds.lo[k] > 2*size for k in (0, 2)):
            continue
        x, z = (coordinate((bounds.hi[k]+bounds.lo[k])/2, size) for k in (0, 2))
        tile = cells.setdefault((x, z), Cell("Cell"+code(x, z), grid=(x, z)))
        tile.add(name, refs[name], parts, scene)
        node = doc.get(name)
        removal.append((node["start"], node["end"], ""))
    if not cells:
        raise ValueError("No static entities fit the grid. Select a larger cell size.")
    return list(cells.values()), splice(doc.text, removal)


def ranges(cells, eye, size):
    span = []
    for k in (0, 2):
        start = min(eye[k], *(c.lo[k] for c in cells))
        end = max(eye[k], *(c.hi[k] for c in cells))
        span.append(range(coordinate(start, size), coordinate(end, size)+1))
    if len(span[0])*len(span[1]) > 1024:
        raise ValueError("The camera and scene need over 1024 regions. Increase cell size.")
    return span
