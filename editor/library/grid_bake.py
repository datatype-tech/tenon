"""Produce level fragments and distant geometry from the engine's own parsed scene."""
import json
import subprocess

from .dependencies import read
from .document import Document
from .grid_layout import split
from .grid_tiers import regions
from .proxy import bake, load, materials


def run(*command):
    result = subprocess.run(command, capture_output=True, timeout=240)
    if result.returncode:
        raise ValueError((result.stderr or result.stdout).decode(errors="replace").strip()[-1000:])


def capture(app, source, work):
    """Pair instance IDs from the renderer with world-space triangle ranges at the same time."""
    folder = work / "geometry"
    report = work / "view.json"
    base = ["--scene", source, "--lod", "0", "--time", "0", "--width", "32", "--height", "18"]
    run(app, "render", *base, "--headless", "--backend", "cpu", "--threads", "1", "--quality", "live",
        "--inspect", report, "-o", work / "frame.png")
    run(app, "snapshot", folder, *base)
    return folder, json.loads(report.read_bytes()), json.loads((folder / "scene.gltf").read_bytes())


def layer(doc, cell, name):
    """Keep child transforms, sibling order and the declarations for referenced materials."""
    names = cell.required.union(cell.roots)
    body = "\n".join("    " + doc.content(key) for key in doc.nodes if key in names)
    return f"level {name} {{\n{body}\n}}\n"


def build(app, source, stem, work, options):
    doc = Document(app, source, read(source))
    folder, snapshot, scene = capture(app, source, work)
    if (len(doc.nodes) != snapshot["declarations"] or
            set(doc.nodes) != {e["name"] for e in snapshot["entities"][:snapshot["declarations"]]}):
        raise ValueError("The declarations changed during capture")
    cells, base = split(doc, snapshot, scene, options["cell"], options["always"], source.parent)
    rows, jobs = regions(cells, snapshot["camera"]["eye"], stem, options)
    output = work / "generated"
    output.mkdir()
    at = doc.get("Game")["identifier"]
    base = base[:at] + stem + "_Base" + base[at+len(source.stem):]
    (output / (stem+"_Base.tnm")).write_bytes(base.encode())
    lib = load(app)
    keys = materials(lib, folder, scene) if jobs else []
    details = []
    for cell in cells:
        prefix = f"{stem}_{cell.name}"
        (output / (prefix+".tnm")).write_bytes(layer(doc, cell, prefix).encode())
        summary = dict(name=cell.name, entities=cell.roots, lo=cell.lo, hi=cell.hi,
                       triangles=cell.triangles, draws=len(cell.parts))
        details.append(summary)
    lookup = {entry["name"]: entry for entry in details}
    clusters = []
    count = distant = reduced = 0
    for node, tier in jobs:
        prefix = f"{stem}_{node.name}"
        dest = output / (prefix+".glb")
        parts = [part for c in node.members for part in c.parts]
        model = bake(lib, folder, scene, keys, parts, dest, tier["ratio"], tier["error"])
        proxy = f'level {prefix}_Proxy {{\n    entity Proxy {{ type=model; src="{dest.name}"; }}\n}}\n'
        (output / (prefix+"_Proxy.tnm")).write_bytes(proxy.encode())
        stats = dict(triangles=model.triangles, draws=len(model.draws), error=model.error, bytes=dest.stat().st_size)
        original = sum(c.triangles for c in node.members)
        if node.depth == 1:
            lookup[node.name]["proxy"] = stats
        else:
            clusters.append(dict(name=node.name, tier=node.depth, cells=[c.name for c in node.members],
                                 uses=node.uses, original=original, proxy=stats))
        count += original
        distant += model.triangles
        reduced += (len(node.members)-1)*node.uses
    totals = dict(regions=len(rows), cells=len(cells), moved=sum(len(c.roots) for c in cells),
                  triangles=sum(c.triangles for c in cells), maxLayers=max(len(r["layers"]) for r in rows),
                  scene=snapshot["triangles"], proxies=len(jobs), original=count, distant=distant)
    info = dict(version=1, source=source.name, options=options, cells=details, totals=totals)
    if options.get("tiers"):
        info["clusters"] = clusters
        totals.update(clusters=len(clusters), savedLayers=reduced)
    layout = dict(version=1, blocks=4, prepare=12, prepare_ms=3, lookahead=2,
                  models_kib=options["models_kib"], budget_kib=options["budget_kib"], regions=rows)
    if options.get("carry"):
        layout["carry"] = options["carry"]
    return output, info, layout
