"""Graph authoring, asset relocation and the real Bid material loader share one contract."""
import json
import shutil

from common import ROOT, capture, check, run, pfm
from asset_packs import cli, project
from library.materials import inspect


def projection(root):
    scene = root / "Study.tnm"
    material = dict(version=1, surface_graph=dict(size=64, nodes=[dict(id="Point", op="uv")],
                                                   outputs=dict(color="Point")))
    (root / "Coords.material.json").write_text(json.dumps(material))
    for shape in ("sphere", "torus", "ring", "cylinder"):
        scene.write_text(f"""level Study {{
    entity Camera {{ type=camera; pos=0,0,4; target=0,0,0; ortho=1.4; }}
    entity Test {{ type=material; material_file="Coords.material.json"; }}
    entity Shape {{ type={shape}; material=Test; segments=64; }}
}}""")
        layers = root / shape
        run("--scene", scene, "--spp", 1, "--width", 128, "--height", 128,
            "--aov-dir", layers, "-o", root / (shape + ".pfm"))
        image = pfm(layers / "albedo.pfm", 128, 128, 3)
        u = image[3*(70*128+29):3*(70*128+99):3]
        assert abs(u[35]-.25) < .02 and u[0] > .35 and u[-1] < .15, (shape, u)
        assert all(0 <= a-b < .02 for a, b in zip(u, u[1:])), (shape, u)


def surface_graph(root):
    projection(root)
    src = project(root / "Kiln")
    assets = src / "assets"
    assets.mkdir()
    name = "Celadon.material.json"
    material = assets / name
    level = assets / "Glaze.tnm"
    sample = ROOT / "samples/levels"
    shutil.copyfile(sample / name, material)
    shutil.copyfile(sample / level.name, level)
    text = level.read_text()
    props = inspect(material)
    graph = props["surface_graph"]
    cli(src, "--strict")

    def record(label):
        return capture(root / label, 128, 72, "--scene", level, "--quality", "live")

    def save(data, extra=None):
        material.write_text(json.dumps(dict(version=1, surface_graph=data, **(extra or {}))))

    ref = record("external")
    save(dict(graph, nodes=graph["nodes"][::-1]), {"normal_scale": .67})
    assert ref == record("reverse")
    payload = json.dumps(json.dumps(graph, separators=(",", ":")))
    level.write_text(text.replace('material_file="' + name + '"',
                                  f"normal_scale=0.67; surface_graph={payload}"))
    assert ref == record("inline")
    level.write_text(text)
    save(dict(graph, outputs={"color": "Gold"}))
    solid = record("solid")
    for channel in ("albedo", "roughness", "normal"):
        assert ref[channel] != solid[channel], channel

    node = dict(id="A", op="value", value=.3)
    valid = dict(size=32, nodes=[node], outputs={"color": "A"})
    bad = [
        dict(valid, size=96), dict(valid, extra=1), dict(valid, outputs={}), dict(valid, nodes=[]),
        dict(valid, nodes=[node, node]), dict(valid, nodes=[dict(node, op="missing")]),
        dict(valid, nodes=[dict(node, a="A")]), dict(valid, nodes=[dict(node, value=1025)]),
        dict(valid, nodes=[dict(node, x=100001)]), dict(valid, outputs={"depth": "A"}),
        dict(valid, outputs={"height": "B"}), dict(valid, nodes=[dict(node, value=True)]),
        dict(valid, nodes=[dict(node, id="3A")]), dict(valid, nodes=[dict(node, typo=False)]),
        dict(valid, nodes=[dict(id="A", op="invert", a="A")]),
        dict(valid, nodes=[dict(id="A", op="invert", a="B"), dict(id="B", op="red", a="A")]),
        dict(valid, nodes=[dict(id="A", op="uv"), dict(id="B", op="albedo", a="A")]),
        dict(valid, nodes=[dict(id="A", op="uv"), dict(id="B", op="cells", a="A", value=.5)]),
        dict(valid, nodes=[dict(node, id=f"N{i}") for i in range(65)], outputs={"color": "N0"}),
    ]
    for data in bad:
        save(data)
        try:
            inspect(material)
        except ValueError:
            pass
        else:
            raise AssertionError(data)
        error = run("--scene", level, "-o", root / "failure.png", expect=2)
        assert "surface_graph" in error and not (root / "failure.png").exists(), (data, error)
    cli(src, "--strict", fail=True)
    save(valid)
    cli(src, "--strict")
    save(graph, {"normal_scale": .67})
    cli(src, "--move", "assets/" + name, "assets/Brass.material.json")
    assert "Brass.material.json" in level.read_text()
    assert ref == record("moved")


if __name__ == "__main__":
    check({"surface_graph": surface_graph})
