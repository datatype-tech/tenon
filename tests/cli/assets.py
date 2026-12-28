import base64
import json
import struct

from common import ROOT, capture, check, run


def level(root):
    filename = ROOT / "samples/levels/Lightbox.tnm"
    result = capture(root / "tnm", 85, 63, "--scene", filename, "--bounces", 1)
    assert len(set(result["id"])) >= 8
    assert max(result["color"]) > 1
    for src in ("level Wrong {}", "level Bad { entity A { type = box; size = 1,0,1; }}",
                "level Bad {entity Test {mesh=unknown;}}", "level Bad {}"):
        bad = root / "Bad.tnm"
        bad.write_text(src)
        log = run("--scene", bad, "-o", root / "invalid.png", expect=2)
        assert "Bad.tnm" in log and not (root / "invalid.png").exists()


def segments(root):
    stage = root / "Lens.tnm"
    for quality in (8, 32, None, 128):
        report = root / f"scene-{quality}.json"
        key = f"segments={quality};" if quality else ""
        stage.write_text(f"""
        level Lens {{
            entity Matte {{ type=material; color=0.1,0.3,0.7; }}
            entity Orb {{ type=sphere; {key} material=Matte; }}
            entity Loop {{ type=torus; {key} pos=0,1,0; }}
            entity Base {{ mesh=cylinder; {key} pos=0,-1,0; }}
            entity Dial {{ type=ring; {key} pos=0,-1.7,0; }}
        }}""")
        run("--scene", stage, "--inspect", report, "--width", 64, "--height", 36,
            "--quality", "live", "-o", root / "still.png")
        n = quality or 64
        triangles = n*(n-2) + n*n*3//4 + 12*(quality or 128)
        doc = json.loads(report.read_text())
        assert doc["triangles"] == triangles, (quality, doc["triangles"], triangles)
    for item in ("sphere;segments=0", "ring;segments=7", "sphere;segments=64.5",
                 "cylinder;segments=264", "box;segments=16", 'torus;segments="16"'):
        stage.write_text(f"level Lens {{ entity Fail {{ type={item}; }} }}")
        assert "segments" in run("--scene", stage, "-o", root/"invalid.png", expect=2)


def mesh(mode=4):
    positions = [(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0)]
    raw = b"".join(struct.pack("<6f", *p, 0, 0, 1) for p in positions)
    indices = {4: [0, 1, 2, 0, 2, 3], 5: [0, 1, 3, 2], 6: [0, 1, 2, 3]}[mode]
    raw += struct.pack("<%dH" % len(indices), *indices)
    obj = {
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [2, 3]}],
        "extensionsUsed": ["KHR_lights_punctual"],
        "extensions": {"KHR_lights_punctual": {"lights": [{"type": "directional", "intensity": 1}]}},
        "cameras": [{"type": "orthographic", "orthographic":
                     {"xmag": 2, "ymag": 2, "znear": 0.1, "zfar": 10}}],
        "nodes": [{"name": "面", "mesh": 0, "translation": [1, 0, 0]},
                  {"name": "Hidden", "mesh": 0},
                  {"children": [0], "translation": [-0.5, 0, 0]},
                  {"camera": 0, "translation": [0, 0, 4],
                   "extensions": {"KHR_lights_punctual": {"light": 0}}}],
        "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [0.8, 0.2, 0.1, 1],
                                                "roughnessFactor": 0.25, "metallicFactor": 0}}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1},
                                    "material": 0, "mode": mode, "indices": 2}]}],
        "buffers": [{"byteLength": len(raw)}],
        "bufferViews": [{"buffer": 0, "byteLength": 96, "byteStride": 24},
                        {"buffer": 0, "byteOffset": 96, "byteLength": len(indices)*2}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 4, "type": "VEC3",
             "min": [-0.5, -0.5, 0], "max": [0.5, 0.5, 0]},
            {"bufferView": 0, "byteOffset": 12, "componentType": 5126, "count": 4, "type": "VEC3"},
            {"bufferView": 1, "componentType": 5123, "count": len(indices), "type": "SCALAR"}],
    }
    return obj, raw


def glb(obj, raw):
    def chunk(tag, data, padding):
        data += padding * (-len(data) % 4)
        return struct.pack("<I4s", len(data), tag) + data
    chunks = chunk(b"JSON", json.dumps(obj).encode(), b" ") + chunk(b"BIN\0", raw, b"\0")
    return struct.pack("<4sII", b"glTF", 2, 12 + len(chunks)) + chunks


def gltf(root):
    doc, data = mesh()
    (root / "box.glb").write_bytes(glb(doc, data))
    doc["buffers"][0]["uri"] = "mesh.bin"
    (root / "mesh.bin").write_bytes(data)
    (root / "box.gltf").write_text(json.dumps(doc))
    uri = "data:application/octet-stream;base64," + base64.b64encode(data).decode()
    doc["buffers"][0]["uri"] = uri
    (root / "inline.gltf").write_text(json.dumps(doc))
    base = capture(root / "bin", 64, 64, "--scene", root / "box.glb", "--spp", 1)
    assert base == capture(root / "text", 64, 64, "--scene", root / "box.gltf", "--spp", 1)
    assert base == capture(root / "inline", 64, 64, "--scene", root / "inline.gltf", "--spp", 1)
    assert sum(v != 0 for v in base["id"]) == 16 * 16
    i = 32*64 + 39
    assert base["depth"][i] == 4 and base["depth"][i-12] == 0
    assert base["normal"][3*i+2] == 1 and base["roughness"][i] == 0.25
    assert abs(base["albedo"][3*i] - 0.8) < 1e-6 and base["color"][3*i] > 0.1
    for mode in (5, 6):
        doc, data = mesh(mode)
        del doc["meshes"][0]["primitives"][0]["attributes"]["NORMAL"]
        (root / "mode.glb").write_bytes(glb(doc, data))
        img = capture(root / str(mode), 64, 64, "--scene", root / "mode.glb", "--spp", 1)
        assert img["normal"] == base["normal"] and img["id"] == base["id"]


def bad_asset(root):
    file = root / "bad.glb"
    out = root / "result.png"
    doc, data = mesh()
    cases = [b"", b"invalid", glb(doc, data)[:-4], glb(doc, data[:96] + b"\xff\xff" + data[98:])]
    doc["bufferViews"][0]["byteOffset"] = 9999
    cases.append(glb(doc, data))
    for raw in cases:
        file.write_bytes(raw)
        run("--scene", file, "-o", out, expect=2)
        assert not out.exists()


def gltf_vk(root):
    (root / "test.glb").write_bytes(glb(*mesh()))
    opts = (64, 64, "--scene", root / "test.glb", "--spp", 1)
    a = capture(root / "cpu", *opts)
    b = capture(root / "vk", *opts, backend="vulkan")
    for key in ("id", "normal", "albedo", "depth", "roughness"):
        assert a[key] == b[key], key


if __name__ == "__main__":
    check({"segments": segments, "level": level, "gltf": gltf, "bad_asset": bad_asset, "gltf_vk": gltf_vk})
