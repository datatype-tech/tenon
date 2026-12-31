"""Instance chains, material graph parameters and relative file rewrites must agree."""
import json
from copy import deepcopy

from asset_packs import cli, project
from common import check, run
from material_files import shot


def layers(root):
    src = project(root / "Layers")
    assets = src / "assets"
    base = assets / "Glaze"
    children = assets / "Work"
    base.mkdir(parents=True)
    children.mkdir()
    (base / "Bump.ppm").write_bytes(b"P6\n2 2\n255\n" + bytes([160, 128, 225]) * 4)
    stage = assets / "Stage.tnm"
    original = base / "Base.material.json"
    palette = children / "Dye.material.json"
    leaf = assets / "Paint.material.json"
    graph = dict(size=32, outputs=dict(color="Tint", roughness="Finish"),
                 nodes=[dict(id="Tint", op="color", value=[.66, .04, .21]), dict(id="Finish", op="value", value=.8)])
    root_doc = dict(version=1, surface_graph=graph, metallic=.1, normal_map="Bump.ppm")
    dye = dict(version=1, parent="../Glaze/Base.material.json",
               params=dict(nodes=dict(Tint=[.02, .55, .24], Finish=.77), metallic=.48))
    paint = dict(version=1, parent="Work/Dye.material.json", params=dict(nodes=dict(Finish=.34), metallic=.31))

    def put(file, data):
        file.write_text(json.dumps(data, ensure_ascii=False))

    def write(name, params=None):
        patch = " material_params=" + json.dumps(json.dumps(params)) + ";" if params else ""
        stage.write_text("level Stage {\n"
                         "  entity Eye {type=camera; pos=0,0,3; target=0,0,0;}\n"
                         f'  entity Wall {{type=material; material_file="{name}";{patch}}}\n'
                         "  entity Pot {type=sphere; material=Wall;}\n"
                         "  entity Sun {type=sun; direction=0.2,-1,-0.7; intensity=4;}\n}\n")

    put(original, root_doc)
    put(palette, dye)
    put(leaf, paint)
    write(leaf.name)
    reference = shot(stage, root / "linked.png")
    graph_index = cli(src, "--strict")
    edges = {(e["from"], e["to"]) for e in graph_index["edges"] if e["field"] == "parent"}
    assert edges == {("assets/Paint.material.json", "assets/Work/Dye.material.json"),
                     ("assets/Work/Dye.material.json", "assets/Glaze/Base.material.json")}, edges
    flat = deepcopy(root_doc)
    flat["surface_graph"]["nodes"][0]["value"] = [.02, .55, .24]
    flat["surface_graph"]["nodes"][1]["value"] = .34
    flat["metallic"] = .31
    target = base / "Flat.material.json"
    put(target, flat)
    write("Glaze/" + target.name)
    assert shot(stage, root / "flat.png") == reference
    write(leaf.name, dict(nodes=dict(Tint=[.2, .02, .71]), metallic=.86))
    local = shot(stage, root / "local.png")
    assert local != reference
    flat["surface_graph"]["nodes"][0]["value"] = [.2, .02, .71]
    flat["metallic"] = .86
    put(target, flat)
    write("Glaze/" + target.name)
    assert shot(stage, root / "local-flat.png") == local
    write(leaf.name)

    def reject():
        cli(src, "--strict", fail=True)
        run("--scene", stage, "-o", root / "invalid.png", expect=2)
        assert not (root / "invalid.png").exists()

    for bad in (dict(dye, parent="../Paint.material.json"), dict(dye, parent="Dye.material.json"),
                dict(dye, parent="../Missing.material.json"), dict(dye, parent="../../Escaped.material.json"),
                dict(dye, params=dict(metallic=2)), dict(dye, params=dict(nodes=dict(Finish=[.25, .25, .25]))),
                dict(dye, params=dict(nodes=dict(Wrong=.5))), dict(dye, params={}), dict(dye, roughness=.66)):
        put(palette, bad)
        reject()
    put(palette, dye)
    link = leaf.name
    for i in range(7):
        nested = assets / f"Nested{i}.material.json"
        put(nested, dict(version=1, parent=link))
        link = nested.name
        write(link)
        if i == 5:
            cli(src, "--strict")
            assert shot(stage, root / "depth.png") == reference
    reject()
    nested.unlink()
    write(leaf.name)
    cli(src, "--move", "assets/Work/Dye.material.json", "assets/Glaze/Seed.material.json")
    assert json.loads(leaf.read_bytes())["parent"] == "Glaze/Seed.material.json"
    cli(src, "--move", "assets/Glaze", "assets/World/Finishes")
    cli(src, "--strict")
    assert shot(stage, root / "moved.png") == reference
    assert json.loads((assets / "World/Finishes/Base.material.json").read_bytes()) == root_doc


if __name__ == "__main__":
    check({"material_layers": layers})
