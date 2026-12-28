"""Compare lossless wired models and malformed streams through the public CLI."""
import base64
import copy
import json
import struct
import subprocess

from common import EXE, ROOT, capture, check, run
from assets import glb, mesh


def pack(src, dst, extension="khr", ok=True):
    result = subprocess.run([EXE, "meshpack", src, "--extension", extension, "-o", dst],
                            text=True, capture_output=True, timeout=45)
    assert result.returncode == (0 if ok else 2), (result.stdout, result.stderr)
    return result.stdout


def split(blob):
    offset = 20 + struct.unpack_from("<I", blob, 12)[0]
    return json.loads(blob[20:offset]), blob[offset+8:]


def render(path, src):
    return capture(path, 64, 64, "--scene", src, "--spp", 1)


def roundtrip(root):
    src = root / "original.glb"
    for mode in (4, 5, 6):
        src.write_bytes(glb(*mesh(mode)))
        before = render(root / f"plain-{mode}", src)
        for variant in ("ext", "khr"):
            folder = root / f"{variant}-{mode}"
            dst = folder / "角色.glb"
            ext = variant.upper() + "_meshopt_compression"
            assert ext in pack(src, dst, variant)
            document, raw = split(dst.read_bytes())
            assert ext in document["extensionsRequired"]
            assert [v["extensions"][ext]["mode"] for v in document["bufferViews"]] == ["ATTRIBUTES", "INDICES"]
            assert render(folder / "packed", dst) == before
            uri = "data:application/octet-stream;base64," + base64.b64encode(raw).decode()
            document["buffers"][0]["uri"] = uri
            text = dst.with_suffix(".gltf")
            text.write_text(json.dumps(document))
            assert render(folder / "inline", text) == before
            packed = dst.read_bytes()
            pack(src, dst, ok=False)
            assert dst.read_bytes() == packed
            pack(dst, folder / "again.glb", ok=False)

    actor = ROOT / "samples/library/characters/Courier_L2.glb"
    out = root / "small.glb"
    pack(actor, out)
    assert out.stat().st_size < actor.stat().st_size
    assert render(root / "courier", actor) == render(root / "compact", out)
    subprocess.run([EXE, "motion", out, "--check", ROOT / "samples/timelines/Courier.tnam"],
                   cwd=root, check=True, capture_output=True)


def filtered(root):
    # The quad in assets.mesh() encoded by meshoptimizer 1.3 with Exp(16)
    # and TRIANGLES. Unlike the SDK writer these streams use a post filter
    # and a topology-aware encoder. Additional views exercise the other filters.
    doc, binary = mesh()
    src = root / "quad.glb"
    src.write_bytes(glb(doc, binary))
    before = render(root / "quad", src)
    ext = "KHR_meshopt_compression"
    packed = bytearray()
    views = []
    size = 0

    def view(stride, mode, filter_name, data):
        nonlocal size
        stream = bytes.fromhex(data)
        count = 6 if mode == "TRIANGLES" else 4
        metadata = {"buffer": 0, "byteOffset": len(packed), "byteLength": len(stream),
                    "byteStride": stride, "count": count, "mode": mode, "filter": filter_name}
        result = {"buffer": 1, "byteOffset": size, "byteLength": stride*count, "extensions": {ext: metadata}}
        if mode == "ATTRIBUTES":
            result["byteStride"] = stride
        views.append(result)
        size += stride*count
        packed.extend(stream)
        packed.extend(bytes(-len(packed) % 4))

    view(24, "ATTRIBUTES", "EXPONENTIAL",
         "a1bebeaaaaaaaa00ff00ff000200010000ff000000020000c0fff100c0fff1000000f1000000f1000000f1004000f2000000000000")
    view(2, "TRIANGLES", "NONE", "e1f000007687566778a9866589689801690000")
    view(4, "ATTRIBUTES", "OCTAHEDRAL", "a1aa0000000000000000000000000000000000000000007f0000")
    view(8, "ATTRIBUTES", "QUATERNION", "a1aaaa00000000000000000000000000000000000000007f000000")
    view(4, "ATTRIBUTES", "COLOR", "a1aa0000000000000000000000000000000000000053f42cff00")
    doc.update(bufferViews=views, buffers=[{"byteLength": len(packed)}, {"byteLength": size}],
               extensionsRequired=[ext])
    doc["extensionsUsed"].append(ext)
    src.write_bytes(glb(doc, packed))
    assert render(root / "filtered", src) == before

    def reject(document, data):
        src.write_bytes(glb(document, data))
        run("--scene", src, "-o", root / "bad.png", expect=2)
        assert not (root / "bad.png").exists()

    reject(doc, bytes(len(packed)))
    for i, key, value in [(0, "count", 0), (0, "count", 0xffffffff), (1, "count", 4),
                          (1, "byteLength", 1), (0, "byteOffset", len(packed)), (1, "byteStride", 1),
                          (0, "filter", "QUATERNION"), (1, "filter", "OCTAHEDRAL"),
                          (2, "buffer", 1), (0, "mode", "INDICES")]:
        bad = copy.deepcopy(doc)
        bad["bufferViews"][i]["extensions"][ext][key] = value
        reject(bad, packed)
    bad = copy.deepcopy(doc)
    del bad["bufferViews"][0]["extensions"]
    reject(bad, packed)
    # The virtual fallback buffer has no data. Index bounds must be checked
    # against the decompressed buffer, not skipped when fallback is absent.
    bad = copy.deepcopy(doc)
    for accessor in bad["accessors"][:2]:
        accessor["count"] = 3
    reject(bad, packed)


check({"meshpack": roundtrip, "mesh_filters": filtered})
