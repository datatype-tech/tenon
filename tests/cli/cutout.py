"""Two UV sets, independent material operations and visibility of a rear quad."""
import copy
import json
import math
import struct
import zlib

from assets import glb
from common import check, run, pfm
from snapshot import export
from textures import textured, read, pixel


def pattern():
    def block(tag, data):
        return struct.pack(">I",len(data))+tag+data+struct.pack(">I",zlib.crc32(tag+data))
    rows = bytes([0, 255,0,0,0, 0,255,0,255, 0, 0,0,255,180, 255,255,255,255])
    header = struct.pack(">IIBBBBB", 2,2,8,6,0,0,0)
    return (b"\x89PNG\r\n\x1a\n" + block(b"IHDR", header)
            + block(b"IDAT", zlib.compress(rows)) + block(b"IEND", b""))


def layers():
    doc, data = textured()
    doc["extensionsUsed"].append("KHR_texture_transform")
    doc["bufferViews"].append({"buffer":0, "byteOffset":len(data), "byteLength":32})
    data += struct.pack("<8f", 1,1, 0,1, 0,0, 1,0)
    doc["accessors"].append({"bufferView":3, "componentType":5126, "count":4, "type":"VEC2"})
    doc["meshes"][0]["primitives"][0]["attributes"]["TEXCOORD_1"] = 4
    doc["bufferViews"].append({"buffer":0, "byteOffset":len(data), "byteLength":len(pattern())})
    doc["images"] = [{"bufferView":4, "mimeType":"image/png"}]
    data += pattern()
    doc["buffers"][0]["byteLength"] = len(data)
    m = doc["materials"][0]
    transform = {"offset":[1,0], "rotation":math.pi/2, "scale":[1,1], "texCoord":1}
    m.update(alphaMode="MASK", alphaCutoff=.5)
    m["pbrMetallicRoughness"] = {
        "baseColorTexture":{"index":0,"extensions":{"KHR_texture_transform":transform}},
        "baseColorFactor":[1,1,1,.6], "metallicFactor":0}
    rear = copy.deepcopy(doc["meshes"][0])
    rear["primitives"][0]["material"] = 1
    doc["meshes"].append(rear)
    doc["materials"].append({"pbrMetallicRoughness":{"baseColorFactor":[1,0,1,1]}})
    doc["nodes"][1].update(mesh=1, translation=[.5,0,-1])
    doc["scenes"][0]["nodes"].append(1)
    return doc, data


def channel(img, key, x, y):
    return img[key][(63-y)*64+x]


def check_layers(img):
    assert pixel(img,34,26)==[1,1,1] and pixel(img,45,26)==[0,1,0], pixel(img,34,26)
    # UV0 still drives emission. Multiplying the lower-left alpha by .6
    # pushes it below .5, so both lower samples see the rear quad.
    assert pixel(img,34,26,"color")==[1,0,0]
    assert pixel(img,34,37)==pixel(img,45,37)==[1,0,1], pixel(img,34,37)
    assert channel(img,"id",34,26)!=channel(img,"id",34,37)
    assert abs(channel(img,"depth",34,26)-4)<1e-5
    assert abs(channel(img,"depth",34,37)-5)<1e-5


def preview(root, path):
    doc, data = layers()
    doc["cameras"][0] = {"type":"perspective", "perspective":
                         {"yfov":2*math.atan(.5), "znear":.1, "zfar":10}}
    def live():
        path.write_bytes(glb(doc, data))
        out = root / "live.pfm"
        run("--scene", path, "--quality", "live", "--width", 64, "--height", 64,
            "--no-denoise", "-o", out)
        return {"color":pfm(out, 64, 64, 3)}
    img = live()
    for x,y,expected in [(34,26,[1.092,.092,.092]),(43,26,[0,1.092,0]),
                         (34,37,[.092,0,.092]), (42,37,[.092,0,.092])]:
        got = pixel(img, x,y, "color")
        assert all(abs(a-b)<1e-5 for a,b in zip(got,expected)), (x,y,got,expected)
    # UV0 green has zero occlusion, the fully red texel has one.
    doc["materials"][0]["occlusionTexture"] = {"index":0,"strength":.5}
    img = live()
    assert abs(pixel(img,43,26,"color")[1]-1.046)<1e-5
    assert abs(pixel(img,34,26,"color")[0]-1.092)<1e-5


def shadow(root, path, backend):
    doc, data = layers()
    # Move the receiver and the cast shadow 1.5 units left, out from behind
    # the mask. Every camera ray here hits the same untextured receiver.
    doc["nodes"][1]["translation"] = [-1,0,-1]
    doc["materials"][1]["pbrMetallicRoughness"]["metallicFactor"] = 0
    rot = math.atan(1.5)/2
    light = doc["nodes"][3].pop("extensions")
    doc["nodes"].append({"extensions":light, "rotation":[0, math.sin(rot), 0, math.cos(rot)]})
    doc["scenes"][0]["nodes"].append(4)
    doc["extensions"]["KHR_lights_punctual"]["lights"][0]["intensity"] = 5
    path.write_bytes(glb(doc,data))
    img = read(root,"shadows",path,backend)
    for x in (10,21):
        assert pixel(img,x,26)==pixel(img,x,37)==[1,0,1]
        dark = pixel(img,x,26,"color")
        lit = pixel(img,x,37,"color")
        assert lit[0]>dark[0]+.3 and lit[2]>dark[2]+.3, (dark,lit)


def test(root, backend):
    doc, data = layers()
    path = root / "quad.glb"
    shadow(root, path, backend)
    if backend == "cpu":
        preview(root, path)
    def render(case):
        path.write_bytes(glb(doc, data))
        return read(root, case, path, backend)
    check_layers(render("layers"))
    if backend == "cpu":
        export(root, "world", "--scene", path, "--width", 64, "--height", 64)
        saved = root / "world/scene.gltf"
        info = json.loads(saved.read_text())
        assert "KHR_texture_transform" in info["extensionsUsed"]
        assert info["materials"][0]["alphaMode"] == "MASK"
        assert info["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["texCoord"] == 1
        assert "TEXCOORD_1" in info["meshes"][0]["primitives"][0]["attributes"]
        check_layers(read(root,"imported",saved))
    m = doc["materials"][0]
    base = m["pbrMetallicRoughness"]
    t = base["baseColorTexture"]["extensions"]["KHR_texture_transform"]
    t.update(offset=[0,0], scale=[1,-1])
    mirror = render("signed")
    assert pixel(mirror,34,26)==[1,0,1] and pixel(mirror,34,37)==[1,1,1]
    # Test the factor-only branch with no texture to look up.
    del base["baseColorTexture"]
    del m["emissiveTexture"]
    base["baseColorFactor"] = [1,1,0,.49]
    assert pixel(render("factor"))==[1,0,1]
    base["baseColorFactor"][3] = .5
    assert pixel(render("equal"))==[1,1,0]
    if backend == "cpu":
        base["baseColorTexture"] = {"index":0, "texCoord":2}
        path.write_bytes(glb(doc, data))
        run("--scene", path, "-o", root/"bad.png", expect=2)


if __name__ == "__main__":
    check({"cutout":lambda root:test(root,"cpu"), "cutout_vk":lambda root:test(root,"vulkan"),
           "cutout_compute":lambda root:test(root,"compute")})
