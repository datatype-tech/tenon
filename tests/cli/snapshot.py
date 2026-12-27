"""A baked pose must be readable by Tenon itself without an external editor."""
import json
import math
import struct
import subprocess

from common import EXE, check, run, png


def export(root, *args, expect=0):
    p = subprocess.run([EXE, "snapshot", *map(str, args)], text=True, cwd=root, timeout=60,
                       capture_output=True)
    assert p.returncode == expect, (args, p.stdout, p.stderr)
    return p.stdout + p.stderr


def snapshot(root):
    dest = root / "长风 $(touch unsafe)"
    export(root, dest, "--scene", "wind", "--time", 0.57, "--lod", 2, "--fov", 40)
    assert not (root / "unsafe").exists()
    source = dest/"scene.gltf"
    doc = json.loads(source.read_text())
    data = (dest/"scene.bin").read_bytes()
    vertex = struct.Struct("<12f")
    assert doc["extensions"]["KHR_lights_punctual"]["lights"]
    assert doc["bufferViews"][0]["byteStride"] == vertex.size
    assert len(doc["meshes"]) > 25 and doc["images"] and len(data) > 300000
    covered = 0
    for mesh in doc["meshes"]:
        primitive = mesh["primitives"][0]
        assert primitive["material"] < len(doc["materials"])
        acc = doc["accessors"][primitive["attributes"]["POSITION"]]
        assert acc["count"] % 3 == 0 and acc["byteOffset"] == covered
        covered += vertex.size*acc["count"]
    assert covered == len(data)
    for row in vertex.iter_unpack(data):
        assert all(map(math.isfinite, row))
        assert abs(math.hypot(*row[3:6])-1) < 0.001 and abs(math.hypot(*row[8:11])-1) < 0.001
    for image in doc["images"]:
        assert (dest/image["uri"]).read_bytes().startswith(b"\x89PNG")
    view = doc["cameras"][0]["perspective"]
    assert abs(view["aspectRatio"]-16/9)<1e-5 and abs(math.degrees(view["yfov"])-40)<1e-5
    run("--scene", source, "--width", 96, "--height", 54, "--spp", 1, "-o", root/"pose.png")
    png(root/"pose.png", 96, 54)
    export(root, dest, expect=2)
    assert (dest/"scene.bin").read_bytes() == data
    export(root, "Other", "--scene", "wind", "--time", 0.94, "--lod", 2)
    assert (root/"Other/scene.bin").read_bytes() != data
    export(root, "Invalid", "--scene", "nope", expect=2)
    export(root, "Invalid", "--clip", "nope", expect=2)
    assert not (root/"Invalid").exists()


if __name__ == "__main__":
    check(dict(snapshot=snapshot))
