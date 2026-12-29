import base64
import json
import struct
import zlib

from assets import glb, mesh
from common import capture, check, run


def checker():
    def block(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    # RGB, top row muted red and green, bottom row blue and white.
    pixels = bytes([0, 128, 0, 0, 0, 128, 0, 0, 0, 0, 255, 255, 255, 255])
    head = struct.pack(">IIBBBBB", 2, 2, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + block(b"IHDR", head)
            + block(b"IDAT", zlib.compress(pixels)) + block(b"IEND", b""))


def textured(offset=0.0, wrap=10497, nearest=True):
    doc, data = mesh()
    doc["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": 32})
    data += struct.pack("<8f", offset, 1, offset+1, 1, offset+1, 0, offset, 0)
    doc["accessors"].append({"bufferView": 2, "componentType": 5126, "count": 4, "type": "VEC2"})
    doc["meshes"][0]["primitives"][0]["attributes"]["TEXCOORD_0"] = 3
    doc["samplers"] = [{"magFilter": 9728 if nearest else 9729, "wrapS": wrap, "wrapT": wrap}]
    doc["textures"] = [{"source": 0, "sampler": 0}]
    doc["materials"][0] = {
        "pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
                                 "metallicRoughnessTexture": {"index": 0}},
        "emissiveTexture": {"index": 0}, "emissiveFactor": [1, 1, 1]}
    doc["extensions"]["KHR_lights_punctual"]["lights"][0]["intensity"] = 0
    doc["buffers"][0]["byteLength"] = len(data)
    return doc, data


def fixture(root, name, backend="cpu", **options):
    doc, data = textured(**options)
    png = checker()
    doc["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": len(png)})
    doc["images"] = [{"bufferView": 3, "mimeType": "image/png"}]
    doc["buffers"][0]["byteLength"] += len(png)
    path = root / (name + ".glb")
    path.write_bytes(glb(doc, data + png))
    return read(root, name, path, backend)


def read(root, name, path, backend="cpu"):
    return capture(root / name, 64, 64, "--scene", path, "--spp", 1, "--bounces", 0,
                   "--no-denoise", backend=backend)


def pixel(img, x=34, y=26, key="albedo"):
    index = 3*((63-y)*64+x)
    return img[key][index:index+3].tolist()


def verify(image):
    red = pixel(image)
    assert red[1:] == [0, 0] and abs(red[0] - 0.21586) < 1e-5, red
    assert pixel(image, key="color") == red
    assert pixel(image, 34, 37) == [0, 0, 1]
    assert pixel(image, 45, 37) == [1, 1, 1]
    assert abs(image["roughness"][(63-26)*64+45] - 128/255) < 1e-6


def textures(root):
    base = fixture(root, "embedded")
    verify(base)
    doc, data = textured()
    (root / "mesh.bin").write_bytes(data)
    (root / "map image.png").write_bytes(checker())
    doc["buffers"][0]["uri"] = "mesh.bin"
    for i, uri in enumerate(["map%20image.png",
                             "data:image/png;base64," + base64.b64encode(checker()).decode()]):
        doc["images"] = [{"uri": uri}]
        file = root / "image.gltf"
        file.write_text(json.dumps(doc))
        assert base == read(root, "test"+str(i), file)
    doc["images"] = [{"uri": "missing.png"}]
    file.write_text(json.dumps(doc))
    run("--scene", file, "--output", root / "out.png", expect=2)


def sampler(root):
    red = pixel(fixture(root, "repeat", offset=1))
    assert red[0] > 0.2 and red[1] == 0
    mirror = fixture(root, "mirror", offset=1, wrap=33648)
    assert pixel(mirror, 45) == red and pixel(mirror)[1] > 0.2
    clamp = fixture(root, "clamp", offset=1, wrap=33071)
    assert pixel(clamp, 45)[1] > 0.2 and pixel(clamp)[1] > 0.2
    mixed = fixture(root, "bilinear", nearest=False)
    assert all(v > 0.2 for v in pixel(mixed, 39, 31))


def texture_vk(root):
    result = fixture(root, "vk", backend="vulkan")
    verify(result)
    a = fixture(root, "filtered", nearest=False)
    b = fixture(root, "filteredv", backend="vulkan", nearest=False)
    for key in ("albedo", "roughness", "color"):
        assert max(abs(i-j) for i, j in zip(a[key], b[key])) < 0.00001


def detail(root, backend="cpu"):
    doc, data = textured()
    doc["materials"][0]["normalTexture"] = {"index": 0, "scale": 0.5}
    doc["materials"][0]["occlusionTexture"] = {"index": 0, "strength": 0.8}
    doc["images"] = [{"uri": "normal.png"}]
    (root / "normal.png").write_bytes(checker())
    doc["buffers"][0]["uri"] = "mesh.bin"
    (root / "mesh.bin").write_bytes(data)
    path = root / "detail.gltf"
    path.write_text(json.dumps(doc))
    normal = pixel(read(root, "detail", path, backend), 45, 37, "normal")
    assert abs(abs(normal[0]) - 0.40825) < 0.005 and normal[2] > 0.8, normal

    # A high frequency grid must converge to a linear-light rather than sRGB average.
    scene = root / "Grid.tnm"
    scene.write_text("""
level Grid {
    entity Lens { type=camera; pos=0,0,2; target=0,0,0; ortho=4; }
    entity Wall { type=box; size=3,3,0.2; color=1,1,1; scale=100; albedo_map="normal.png"; }
}""")
    avg = pixel(read(root, "grid", scene, backend), 32, 32)
    assert abs(avg[0] - 0.304) < 0.005 and abs(avg[2] - 0.5) < 0.005, avg


def relief(root, backend="cpu"):
    # A constant tilted normal has unit tangent slope. AO uses linear red.
    def image(name, rgb):
        def chunk(tag, data):
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
        head = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
        row = zlib.compress(bytes([0, *rgb]))
        (root / name).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head)
                                  + chunk(b"IDAT", row) + chunk(b"IEND", b""))

    image("Tilt.png", (255, 128, 255))
    image("AO.png", (0, 0, 0))
    scene = root / "Wall.tnm"
    body = """level Wall {
        entity Eye { type=camera; pos=0,0,3; target=0,0,0; ortho=4; }
        entity Screen { type=box; size=6,6,0.2; color=1,1,1; roughness=0.8; %s }
    }"""

    def surface(t):
        fields = 'normal_map="Tilt.png"; occlusion_map="AO.png"; normal_scale=' + str(t) + ';'
        scene.write_text(body % fields)
        return pixel(read(root, "tilt" + str(t), scene, backend), key="normal")

    for t in (0, .125, .5, 1.0, 2.0):
        x, y, z = surface(t)
        assert abs(abs(x/z) - t) < .001 and abs(y/z) < .01 and z > 0, (t, x, y, z)
    if backend != "cpu":
        return
    import math
    from common import pfm
    for strength in (0, .25, 1):
        scene.write_text(body % f'occlusion_map="AO.png"; occlusion_strength={strength};')
        image = root / "ambient.pfm"
        run("--scene", scene, "--width", 64, "--height", 64, "--quality", "live", "-o", image)
        mid = pfm(image, 64, 64, 3)[3*(64*32 + 32)]
        assert math.isclose(mid, (1-strength)*.092, abs_tol=1.e-5), mid
    for invalid in ('normal_map="Tilt.png"; normal_scale=-1;', 'normal_scale=1;',
                    'occlusion_map="AO.png"; occlusion_strength=1.01;', 'occlusion_strength=1;'):
        scene.write_text(body % invalid)
        run("--scene", scene, "-o", image, expect=2)


if __name__ == "__main__":
    check({"relief": relief, "relief_vk": lambda root: relief(root, "vulkan"),
           "detail": detail, "detail_vk": lambda root: detail(root, "vulkan"), "textures": textures, "sampler": sampler, "texture_vk": texture_vk})
