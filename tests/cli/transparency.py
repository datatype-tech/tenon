"""Linear front-to-back composition, coverage shadows and zero-alpha holes."""
import copy
import json
import math
from assets import mesh, glb
from common import check, run, pfm
from cutout import layers, channel
from snapshot import export
from textures import pixel, read


def sheet(color, alpha, blend):
    return {"alphaMode": "BLEND" if blend else "OPAQUE", "emissiveFactor": color,
            "pbrMetallicRoughness": {"baseColorFactor": [0, 0, 0, alpha], "metallicFactor": 0}}


def stack():
    scene, raw = mesh()
    scene["extensions"]["KHR_lights_punctual"]["lights"][0]["intensity"] = 0
    scene["materials"] = [sheet([1, 0, 0], .25, True), sheet([0, 1, 0], .5, True),
                           sheet([0, 0, 1], 0, False)]
    for i in [1, 2]:
        quad = copy.deepcopy(scene["meshes"][0])
        quad["primitives"][0]["material"] = i
        scene["meshes"].append(quad)
        scene["nodes"].append({"mesh": i, "translation": [.5, 0, -i]})
    scene["scenes"][0]["nodes"] = [4, 5, 2, 3]
    return scene, raw


def assert_rgb(frame, expected, x=34, y=26):
    color = pixel(frame, x, y, "color")
    assert all(abs(got - want) < 2e-5 for got, want in zip(color, expected)), (color, expected)


def shadows(root, path, mode):
    doc, raw = layers()
    doc["nodes"][1]["translation"] = [-1, 0, -1]
    doc["materials"][1]["pbrMetallicRoughness"]["metallicFactor"] = 0
    rot = math.atan(1.5) / 2
    light = doc["nodes"][3].pop("extensions")
    doc["nodes"].append({"extensions": light, "rotation": [0, math.sin(rot), 0, math.cos(rot)]})
    doc["scenes"][0]["nodes"].append(4)
    doc["extensions"]["KHR_lights_punctual"]["lights"][0]["intensity"] = 5
    m = doc["materials"][0]
    m["alphaMode"] = "BLEND"
    m["pbrMetallicRoughness"].pop("baseColorTexture")
    values = []
    for k, a in enumerate([0, .65, 1]):
        m["pbrMetallicRoughness"]["baseColorFactor"][3] = a
        path.write_bytes(glb(doc, raw))
        img = read(root, "shadow-" + str(k), path, mode)
        values.append(pixel(img, 10, 26, "color")[0])
    lit, partial, dark = values
    assert lit > .3 and dark < 1e-5 and abs(partial / lit - .35) < 1e-4, values


def test(root, mode):
    path = root / "test.glb"
    doc, raw = stack()

    def render(name):
        path.write_bytes(glb(doc, raw))
        return read(root, name, path, mode)

    result = render("ordered")
    assert_rgb(result, [.25, .375, .375])
    assert abs(channel(result, "depth", 34, 26) - 4) < 1e-5
    doc["scenes"][0]["nodes"].reverse()
    assert_rgb(render("reversed"), [.25, .375, .375])
    if mode == "cpu":
        export(root, "out", "--scene", path, "--width", 64, "--height", 64)
        saved = root / "out/scene.gltf"
        info = json.loads(saved.read_text())
        assert sum(m.get("alphaMode") == "BLEND" for m in info["materials"]) == 2
        assert_rgb(read(root, "snapshot", saved), [.25, .375, .375])
        doc["cameras"][0] = {"type": "perspective", "perspective":
                             {"yfov": 2*math.atan(.5), "znear": .1, "zfar": 10}}
        path.write_bytes(glb(doc, raw))
        out = root / "live.pfm"
        run("--scene", path, "--quality", "live", "--width", 64, "--height", 64,
            "--no-denoise", "-o", out)
        assert_rgb({"color": pfm(out, 64, 64, 3)}, [.25, .375, .375], 34, 30)
    doc["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"][3] = 0
    gap = render("missing")
    assert_rgb(gap, [0, .5, .5], 34, 30)
    assert abs(channel(gap, "depth", 34, 30) - 5) < 1e-5
    doc, raw = layers()
    doc["materials"][0]["alphaMode"] = "BLEND"
    doc["materials"][1]["emissiveFactor"] = [0, 0, 1]
    tex = render("uv2")
    assert_rgb(tex, [.6, 0, .4])
    assert_rgb(tex, [0, .6, .4], 45, 26)
    assert abs(channel(tex, "depth", 45, 37) - 5) < 1e-5
    shadows(root, path, mode)


if __name__ == "__main__":
    check({"blend": lambda root: test(root, "cpu"), "blend_vk": lambda root: test(root, "vulkan"),
           "blend_compute": lambda root: test(root, "compute")})
