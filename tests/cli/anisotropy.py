"""One texel per pixel in X. Eight per pixel in Y after tilting the plane."""
import math
import struct
import zlib


def pattern():
    def block(tag,data):
        return struct.pack(">I",len(data))+tag+data+struct.pack(">I",zlib.crc32(tag+data))
    raw = b"".join(bytes([0])+b"".join(bytes([255*(x%2),255*(y%2),255]) for x in range(128))
                   for y in range(128))
    size = struct.pack(">IIBBBBB",128,128,8,2,0,0,0)
    return (b"\x89PNG\r\n\x1a\n" + block(b"IHDR",size)
            + block(b"IDAT",zlib.compress(raw)) + block(b"IEND",b""))


def stripes():
    from textures import textured
    from assets import glb
    doc,data = textured(nearest=False)
    # Alternating red columns should survive. Alternating green rows
    # should average to 0.5 in linear color on this 256x256 camera.
    png=pattern()
    doc["bufferViews"].append({"buffer":0,"byteOffset":len(data),"byteLength":len(png)})
    doc["images"] = [{"bufferView":3,"mimeType":"image/png"}]
    data += png
    doc["buffers"][0]["byteLength"] = len(data)
    tilt = math.acos(.125)*.5
    doc["nodes"][0].update(translation=[.5,0,0],scale=[2,2,2],
                           rotation=[math.sin(tilt),0,0,math.cos(tilt)])
    doc["materials"][0] = {"normalTexture":{"index":0,"scale":.4},"pbrMetallicRoughness":{
        "metallicFactor":0.0,"baseColorTexture":{"index":0}}}
    return glb(doc,data)


def verify(folder,backend):
    from common import capture, run
    scene = folder/"Slanted.glb"
    scene.write_bytes(stripes())
    if backend=="cpu":
        for v in ["-1","0","3","32"]:
            run("--anisotropy",v,"--plan",expect=2)
    for count in [1,8]:
        img = capture(folder/str(count),256,256,"--scene",scene,"--spp",1,"--bounces",0,
                      "--no-denoise","--anisotropy",count,backend=backend)
        ids = [3*(256*y+x) for y in range(122,134) for x in range(72,184)]
        red = [img["albedo"][i] for i in ids]
        normal = [img["normal"][i] for i in ids]
        assert max(abs(img["albedo"][i+1]-.5) for i in ids)<.005
        if count==1:
            assert max(red)-min(red)<.01 and max(normal)-min(normal)<.01
        else:
            assert max(red)-min(red)>.9
            assert min(normal)<-.35 and max(normal)>.35


if __name__ == "__main__":
    from common import check
    check({"anisotropy":lambda root:verify(root,"cpu"),
           "anisotropy_compute":lambda root:verify(root,"compute"),
           "anisotropy_vk":lambda root:verify(root,"vulkan")})
