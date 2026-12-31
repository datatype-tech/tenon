"""Static texture replacement, surface factors, and parent-relative paths must survive export."""
import json

from asset_packs import cli, project
from common import check, run
from material_files import shot
from image_fixture import png


def check_images(root):
    src = project(root / "Coatings")
    assets = src / "assets"
    for name in ("Metal", "Dye", "Stage", "Pictures"):
        (assets / name).mkdir(parents=True)
    base = assets / "Metal/A.material.json"
    middle = assets / "Dye/B.material.json"
    finish = assets / "Stage/C.material.json"
    stage = assets / "Stage/Sample.tnm"

    def image(name, rgb):
        path = assets / name
        path.write_bytes(png(2, 2, bytes(rgb) * 4, 3))

    def save(path, data):
        path.write_text(json.dumps(data, ensure_ascii=False))

    def use(name, extra=None):
        params = "" if extra is None else " material_params=" + json.dumps(json.dumps(extra)) + ";"
        stage.write_text("level Sample {\n"
                         "  entity Eye {type=camera; pos=0,0,3; target=0,0,0;}\n"
                         f'  entity Coat {{type=material; material_file="{name}";{params}}}\n'
                         "  entity Pot {type=sphere; material=Coat;}\n"
                         "  entity Sun {type=sun; direction=0.2,-1,-0.7; intensity=4;}\n}\n")

    image("Metal/Input.png", (205, 75, 36))
    image("Dye/Input.png", (26, 180, 92))
    image("Stage/Input.png", (42, 75, 215))
    image("Pictures/Ridge.png", (155, 113, 248))
    image("Pictures/White.png", (255, 255, 255))
    graph = dict(size=32, nodes=[dict(id="UV", op="uv"), dict(id="Photo", op="albedo", a="UV")],
                 outputs=dict(color="Photo"))
    original = dict(version=1, surface_graph=graph, albedo_map="Input.png", normal_map="../Pictures/Ridge.png",
                    occlusion_map="../Pictures/White.png", opacity_map="../Pictures/White.png",
                    metal_rough_map="Input.png", emissive_map="Input.png", emission=[.08, .12, .04])
    factors = dict(normal_scale=.2, occlusion_strength=.6, attenuation_color=[.22, .76, .54],
                   attenuation_distance=1.4, alpha="mask", opacity=.81, cutoff=.33)
    child = dict(version=1, parent="../Metal/A.material.json", albedo_map="Input.png",
                 normal_map="../Pictures/Ridge.png", occlusion_map="Input.png", metal_rough_map="Input.png",
                 emissive_map="Input.png", opacity_map="../Pictures/White.png", params=factors)
    last = dict(version=1, parent="../Dye/B.material.json", albedo_map="Input.png",
                params=dict(normal_scale=1.25, attenuation_color=[.51, .11, .81]))
    save(base, original)
    save(middle, child)
    save(finish, last)
    use("../Metal/A.material.json")
    first = shot(stage, root / "root.png")
    use("../Dye/B.material.json")
    second = shot(stage, root / "middle.png")
    local = dict(alpha="blend", opacity=.64, occlusion_strength=.9, attenuation_distance=2.5)
    use(finish.name, local)
    result = shot(stage, root / "result.png")
    assert len({first, second, result}) == 3
    flat = assets / "Stage/Flat.material.json"
    direct = original | factors | last["params"] | local
    for slot in ("occlusion_map", "metal_rough_map", "emissive_map"):
        direct[slot] = "../Dye/Input.png"
    save(flat, direct)
    use(flat.name)
    assert shot(stage, root / "flat.png") == result
    flat.unlink()
    use(finish.name, local)
    edges = {(e["from"], e["to"]) for e in cli(src, "--strict")["edges"] if e["field"] == "albedo_map"}
    assert edges == {(f"assets/{name}/{key}.material.json", f"assets/{name}/Input.png")
                     for name, key in (("Metal", "A"), ("Dye", "B"), ("Stage", "C"))}, edges

    def reject():
        cli(src, "--strict", fail=True)
        run("--scene", stage, "-o", root / "bad.png", expect=2)
        assert not (root / "bad.png").exists()

    for invalid in (dict(albedo_map="broken.tvt"), dict(albedo_map="../../outside.png"),
                    dict(normal_map=True), dict(occlusion_map=""), dict(params=dict(attenuation_color=[1, 1, 1])),
                    dict(params=dict(normal_scale=33)), dict(params=dict(alpha="cutout"))):
        save(middle, child | invalid)
        reject()
    save(middle, child)
    for invalid in (dict(cutoff=-.01), dict(opacity=2), dict(occlusion_strength=1.1),
                    dict(attenuation_distance=0), dict(attenuation_color=[.25, .7]), dict(alpha=False)):
        use(finish.name, invalid)
        reject()
    use(finish.name, local)
    save(base, {k: v for k, v in original.items() if k != "normal_map"})
    reject()
    save(base, original)
    cli(src, "--move", "assets/Dye/B.material.json", "assets/Pictures/Seed.material.json")
    cli(src, "--move", "assets/Dye/Input.png", "assets/Pictures/Green.png")
    assert json.loads((assets / "Pictures/Seed.material.json").read_bytes())["albedo_map"] == "Green.png"
    assert json.loads(base.read_bytes()) == original
    assert shot(stage, root / "relocated.png") == result
    bundle = root / "Surface.zip"
    cli(src, "--pack", "assets/Stage/Sample.tnm", "-o", bundle)
    new = project(root / "Import")
    cli(new, "--unpack", bundle, "--namespace", "Paint")
    assert shot(new / "assets/Paint/Stage/Sample.tnm", root / "restored.png") == result


if __name__ == "__main__":
    check({"material_textures": check_images})
