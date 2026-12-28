import json
from assets import glb
from common import capture, check, run
from textures import checker, textured


def place_assets(root):
    folder = root / "props"
    folder.mkdir()
    png = checker()
    for i in (0, 1):
        doc, data = textured(offset=1.0, wrap=33071 if i else 10497)
        doc["nodes"][0]["name"] = "Face"
        doc["extensions"]["KHR_lights_punctual"]["lights"][0]["intensity"] = 1000
        if i:
            doc["images"] = [{"uri": "tiles.png"}]
            doc["buffers"][0]["uri"] = "quad.bin"
            (folder / "tiles.png").write_bytes(png)
            (folder / "quad.bin").write_bytes(data)
            (folder / "strip.gltf").write_text(json.dumps(doc))
        else:
            doc["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": len(png)})
            doc["images"] = [{"bufferView": 3, "mimeType": "image/png"}]
            doc["buffers"][0]["byteLength"] += len(png)
            (folder / "panel.glb").write_bytes(glb(doc, data+png))


def arrangement(root):
    place_assets(root)
    source = root / "Layout.tnm"
    source.write_text("""
level Layout {
    entity Lens { type=camera; pos=0,0,3; target=0,0,0; ortho=4; }
    entity Wall { type=box; color=0.5,0.5,0.5; size=7,5,0.2; pos=0,0,-1; }
    entity Row {
        pos=-0.5,0,0;
        entity Left { type=model; src="props/panel.glb"; pos=-1.5,0,0; }
        entity Center { type=model; src="props/strip.gltf"; }
        entity Right { type=model; src="props/panel.glb"; pos=1.5,0,0; }
    }
}""")
    return (96, 64, "--scene", source, "--bounces", 0, "--no-denoise", "--spp", 1)


def rgb(img, x, y, key="albedo"):
    start = 3*((63-y)*96+x)
    return img[key][start:start+3].tolist()


def verify(img):
    red = rgb(img, 20, 28)
    green = rgb(img, 44, 28)
    assert abs(red[0]-0.21586) < 1e-5 and red[1:] == [0, 0]
    assert green == [0, red[0], 0] and rgb(img, 68, 28) == red
    assert rgb(img, 20, 37) == [0, 0, 1] and rgb(img, 44, 37) == [1, 1, 1]
    assert rgb(img, 10, 28) == [0.5]*3
    assert rgb(img, 20, 28, "color") == red  # Embedded lamp was not imported.
    assert len(set(img["id"])) == 4 and min(img["depth"]) == 3


def finishes(root, args, backend):
    path = root / "Layout.tnm"
    original = path.read_text()
    try:
        paint = original.replace('level Layout {', 'level Layout { entity Ink {type=material; color=0.25,0.5,0.75;}')
        path.write_text(paint.replace('entity Left {', 'entity Left { material=Ink; material_slot=0;'))
        shot = capture(root / ("paint-" + backend), *args, backend=backend)
        assert rgb(shot, 20, 28) == [.25, .5, .75]
        assert rgb(shot, 20, 37) == [.25, .5, .75]
        assert rgb(shot, 68, 37) == [0, 0, 1]
        assert abs(rgb(shot, 68, 28)[0] - .21586) < 1e-5
    finally:
        path.write_text(original)


def models(root):
    args = arrangement(root)
    still = capture(root / "still", *args)
    verify(still)
    finishes(root, args, 'cpu')
    moving = capture(root / "moving", *args, "--frames", 2, "--spin", "Right_Face", 60)
    assert still["id"] != moving["id"]
    assert max(map(abs, rgb(moving, 20, 28, "motion"))) < 1e-5
    assert abs(rgb(moving, 70, 28, "motion")[0]) > 1
    assert rgb(moving, 20, 28) == rgb(still, 20, 28)


def opacity(root):
    args = arrangement(root)
    path = root / "Layout.tnm"
    original = path.read_text()
    left = 'entity Left { type=model;'
    # Left and Right share one glTF document. Only Left uses an external
    # opacity image. The red channel on the lower-left texel is zero.
    def masked(params):
        path.write_text(original.replace(left, left + params))
    masked('opacity_map="props/tiles.png";')
    frame = capture(root / "masked", *args)
    assert rgb(frame, 20, 37) == [.5] * 3
    assert rgb(frame, 68, 37) == [0, 0, 1]
    assert rgb(frame, 20, 28)[0] > .21
    for bad in ["opacity_material=0;", 'opacity_map="missing.png";',
                'opacity_map="props/tiles.png"; opacity_material=1;',
                'opacity_map="props/tiles.png"; opacity_material=0.5;']:
        masked(bad)
        message = run(*args[2:], "-o", root / "fail.png", expect=2)
        assert "opacity_" in message, (bad, message)
    assert not (root / "fail.png").exists()


def copies(root):
    place_assets(root)
    source = root / "Copies.tnm"
    instance = 'entity Copy%d {type=model; src="props/panel.glb"; pos=%d,0,0;}'
    body = "".join(instance % (i, i) for i in range(160))
    source.write_text("level Copies {" + body + "}")
    # Without sharing, two material slots per document would exceed the frame limit.
    run("--scene", source, "--width", 16, "--height", 9, "-o", root / "ok.png")
    for bad in ["", "src=1;", 'src="missing.glb";', 'src="bad.obj";']:
        source.write_text("level Copies {" + instance % (0, 0) + "entity Bad {type=model;" + bad + "}}")
        out = run("--scene", source, "-o", root / "fail.png", expect=2)
        assert "Bad" in out and not (root / "fail.png").exists()


def models_vk(root):
    args = arrangement(root)
    verify(capture(root / "vk", *args, backend="vulkan"))
    finishes(root, args, "vulkan")
    shot = (*args, "--frames", 2, "--spin", "Right_Face", 60)
    a = capture(root / "cpu_moving", *shot)
    b = capture(root / "vk_moving", *shot, backend="vulkan")
    for key in ("motion", "id", "albedo", "depth"):
        assert max(abs(x-y) for x, y in zip(a[key], b[key])) < 1e-4


if __name__ == "__main__":
    check({"models": models, "copies": copies, "opacity": opacity, "models_vk": models_vk})
