"""Material instances inherit a linked graph while overriding only selected parameters."""
from copy import deepcopy
import json

from asset_packs import cli, project
from common import ROOT, check, run
from material_files import shot


def material_instances(root):
    src = project(root / "Gallery")
    assets = src / "assets"
    (assets / "Finishes").mkdir(parents=True)
    base = assets / "Finishes" / "Glaze.material.json"
    original = json.loads((ROOT / "samples/levels/Celadon.material.json").read_bytes())
    original["surface_graph"]["size"] = 64
    base.write_text(json.dumps(original))
    stage = assets / "Stage.tnm"
    patch = {"metallic": .16, "nodes": {"Glaze": [.92, .1, .04], "Rough": .91}}

    def write(raw=None, source="Finishes/Glaze.material.json"):
        ref = f'material_file="{source}";' if source else ""
        params = "" if raw is None else f"material_params={json.dumps(raw)};"
        stage.write_text("level Stage {\n"
                         "  entity Camera {type=camera; pos=0,0.4,3; target=0,0,0;}\n"
                         f"  entity A {{type=material; {ref}}}\n"
                         f"  entity B {{type=material; {ref} {params}}}\n"
                         "  entity One {type=sphere; pos=-0.55,0,0; material=A;}\n"
                         "  entity Two {type=sphere; pos=0.55,0,0; material=B;}\n"
                         "  entity Sun {type=sun; direction=0.2,-1,-0.7; intensity=4;}\n}\n")

    write()
    baseline = shot(stage, root / "base.png")
    write(json.dumps(patch))
    instance = shot(stage, root / "instance.png")
    assert baseline != instance
    assert json.loads(base.read_bytes()) == original
    assert len([e for e in cli(src, "--strict")["edges"] if e["field"] == "material_file"]) == 2

    def baked(doc):
        flat = deepcopy(doc)
        flat["metallic"] = patch["metallic"]
        for node in flat["surface_graph"]["nodes"]:
            if node["id"] in patch["nodes"]:
                node["value"] = patch["nodes"][node["id"]]
        (assets / "Copy.material.json").write_text(json.dumps(flat))
        write()
        stage.write_text(stage.read_text().replace('B {type=material; material_file="Finishes/Glaze',
                                                   'B {type=material; material_file="Copy'))
        picture = shot(stage, root / "baked.png")
        (assets / "Copy.material.json").unlink()
        return picture

    assert instance == baked(original)
    updated = deepcopy(original)
    for node in updated["surface_graph"]["nodes"]:
        if node["id"] == "Flutes":
            node["value"] = 5
    base.write_text(json.dumps(updated))
    write(json.dumps(patch))
    after = shot(stage, root / "inherited.png")
    assert instance != after == baked(updated)
    write(json.dumps(patch))
    cli(src, "--move", "assets/Finishes/Glaze.material.json", "assets/Master.material.json")
    assert after == shot(stage, root / "moved.png")
    archive = root / "Kit.zip"
    cli(src, "--pack", "assets/Stage.tnm", "-o", archive)
    target = project(root / "Imported")
    cli(target, "--unpack", archive, "--namespace", "Kit")
    assert after == shot(target / "assets/Kit/Stage.tnm", root / "roundtrip.png")
    base = assets / "Master.material.json"
    malformed = ["", "{}", "[]", "null", '{"metallic":0,"metallic":1}', '{"nodes":{"Rough":1,"Rough":2}}',
                 '{"nodes":{"Glaze":0}}', '{"nodes":{"Rough":[1,2,3]}}', '{"nodes":{"UV":1}}',
                 '{"nodes":{"Missing":1}}', '{"nodes":{"Rough":1025}}', '{"nodes":{"Rough":false}}',
                 '{"surface_graph":{}}', '{"color":[0,0,2]}', '{"metallic":-1}', '{"albedo_map":"x.png"}',
                 '{"nodes":{}}', '{"nodes":null}', '{"scale":0}', '{"ior":5}', '{"amount":1}' + ' ' * 16384]
    for raw in malformed:
        write(raw, base.name)
        cli(src, "--strict", fail=True)
        run("--scene", stage, "-o", root / "invalid.png", expect=2)
    write(json.dumps(patch), "")
    cli(src, "--strict", fail=True)
    run("--scene", stage, "-o", root / "invalid.png", expect=2)
    assert not (root / "invalid.png").exists()


if __name__ == "__main__":
    check({"material_instances": material_instances})
