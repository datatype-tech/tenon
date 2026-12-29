"""A material is one resource even when multiple levels refer to it."""
import json
import shutil

from common import ROOT, check, run
from asset_packs import cli, project


def shot(scene, output):
    run("--scene", scene, "--width", 160, "--height", 90, "--quality", "live", "-o", output)
    return output.read_bytes()


def material_files(root):
    src = project(root / "Gallery")
    assets = src / "assets"
    (assets / "surfaces").mkdir(parents=True)
    (assets / "levels").mkdir()
    stone = assets / "surfaces" / "Stone.material.json"
    texture = assets / "石.png"
    shutil.copy(ROOT / "samples/meridian/assets/fern_02/opacity.png", texture)
    props = dict(version=1, color=[.84, .42, .32], roughness=.36, metallic=.14, albedo_map="../石.png")
    stone.write_text(json.dumps(props, ensure_ascii=False))
    first, second = assets / "Room.tnm", assets / "levels" / "Court.tnm"

    def level(file, prefix):
        return ("level " + file.stem + " {\n"
                "  entity Lens { type=camera; pos=0,0,3; target=0,0,0; }\n"
                '  entity Wall { type=material; material_file="' + prefix + 'surfaces/Stone.material.json"; }\n'
                "  entity Block { type=box; material=Wall; }\n"
                "  entity Sun { type=sun; direction=-0.2,-1,-0.2; intensity=3; }\n}\n")

    first.write_text(level(first, ""))
    second.write_text(level(second, "../"))
    picture = shot(first, root / "first.png")
    assert picture == shot(second, root / "second.png")
    stone.write_text(json.dumps({**props, "color": [0, 0, 1]}, ensure_ascii=False))
    changed = shot(first, root / "changed.png")
    assert picture != changed == shot(second, root / "linked.png")
    graph = cli(src, "--strict")
    assert sum(e["field"] == "material_file" for e in graph["edges"]) == 2
    assert any(e["field"] == "albedo_map" and e["to"] == "assets/石.png" for e in graph["edges"])
    cli(src, "--move", "assets/石.png", "assets/surfaces/stone.png")
    assert json.loads(stone.read_text())["albedo_map"] == "stone.png"
    cli(src, "--move", "assets/surfaces/Stone.material.json", "assets/Wall.json", fail=True)
    cli(src, "--move", "assets/surfaces/Stone.material.json", "assets/Wall.material.json")
    assert 'material_file="../Wall.material.json";' in second.read_text()
    assert changed == shot(second, root / "moved.png")
    archive = root / "Stone.zip"
    cli(src, "--pack", "assets/Room.tnm", "-o", archive)
    dest = project(root / "Studio")
    cli(dest, "--unpack", archive, "--namespace", "Kit")
    assert changed == shot(dest / "assets/Kit/Room.tnm", root / "imported.png")
    stone = assets / "Wall.material.json"
    doc = stone.read_text()
    for bad in ['{}', '{"version":1,"normal_scale":1}', '{"version":1,"occlusion_strength":0}',
                '{"version":1,"normal_map":"A.png","normal_scale":33}',  '{"version":1,"color":[1]}', '{"version":1,"roughness":2}',
                '{"version":1,"scale":0}', '{"version":1,"scale":10001}', '{"version":1,"tint":[0,2,0]}',
                '{"version":1,"color":[0,0,2]}', '{"version":1,"emission":[0,10001,0]}',
                '{"version":1,"color":[1,1,1],"color":[1,1,1]}', '{"version":1,"oops":2}',
                '{"version":1,"normal_map":"/absolute.png"}', '{"version":1,"normal_map":"missing.png"}']:
        stone.write_text(bad)
        cli(src, "--strict", fail=True)
        run("--scene", first, "-o", root / "fail.png", expect=2)
    stone.write_text(doc)
    first.write_text(first.read_text().replace("type=material;", "type=material; metallic=0;"))
    run("--scene", first, "-o", root / "fail.png", expect=2)
    assert not (root / "fail.png").exists()


if __name__ == "__main__":
    check({"material_files": material_files})
