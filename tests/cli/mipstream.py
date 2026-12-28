"""Odd image sizes, mip budgets, failed reads and native ray sampling."""
import ctypes as ct
import json
import os
import struct
import subprocess
import zlib

from common import EXE, ROOT, check, run


def bake(source, target, space="srgb", expect=0):
    p = subprocess.run([EXE, "mipmap", source, "-o", target, "--space", space],
                       capture_output=True, text=True, timeout=60)
    assert p.returncode == expect, (p.stdout, p.stderr)
    return p.stdout


def gradient():
    def block(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    w, h = 257, 131
    pixels = bytearray()
    for y in range(h):
        pixels.append(0)
        for x in range(w):
            pixels.extend([x % 256, 255-y, (x*y) % 256, 255 if (x+y) % 17 else 0])
    header = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + block(b"IHDR", header) +
            block(b"IDAT", zlib.compress(pixels)) + block(b"IEND", b""))


def rendering(root, backend="cpu"):
    image, color, data = root / "光.png", root / "color.tvt", root / "linear.tvt"
    image.write_bytes(gradient())
    assert "10 mips | root 3" in bake(image, color)
    bake(image, data, "linear")
    scene = root / "Paper.tnm"

    def draw(base, rough, name, expect=0, stream=''):
        scene.write_text(f"""level Paper {{
            entity Camera {{ type=camera; pos=0,0,2; target=0,0,0; fov=45; }}
            entity Sun {{ type=sun; direction=0.2,-0.4,-1; color=1.8,1.55,1.32; }}
            entity Wall {{ type=box; size=3,3,0.2; color=1,1,1; scale=1; alpha=mask; cutoff=0.4;
                albedo_map="{base.name}"; emissive_map="{base.name}"; metal_rough_map="{rough.name}";
                occlusion_map="{image.name}"; {stream} }}
        }}""")
        trace = ["--trace", root / "fine.json"] if name == "fine.png" else []
        return run(*trace, "--scene", scene, "--width", 160, "--height", 90, "--spp", 1, "--bounces", 0,
                   "--frames", 4, "-o", root / name, backend=backend, allow_skip=True, expect=expect)

    draw(image, image, "base.png")
    log = draw(color, data, "fine.png")
    records = json.loads((root / "fine.json").read_bytes())["traceEvents"]
    stats = [i["args"] for i in records if i["name"] == "trace"]
    assert len(stats) == 4 and stats[-1]["mips"]["promotions"] == 6
    assert all(r["mips"]["count"] == 2 and r["mips"]["bytes"] <= r["mips"]["budget"] for r in stats)
    if backend != "cpu":
        assert stats[0]["buffers"]["textureWritten"] > 0
        assert all(r["buffers"]["texture"] <= r["buffers"]["total"] for r in stats)
        assert any(r["buffers"]["textureCopied"] for r in stats)
    assert "streamed textures 2" in log and "refined 6" in log and "failed 0" in log, log
    assert (root / "base.png").read_bytes() == (root / "fine.png").read_bytes()
    if backend != "cpu":
        return
    log = draw(color, data, "roots.png", stream="mip_pixels=0; mip_kib=64; mip_blocks=1;")
    assert "refined 0" in log and "/65536 bytes" in log and "read 0" in log, log
    assert (root / "roots.png").read_bytes() != (root / "base.png").read_bytes()
    for param in ("mip_blocks=257", "mip_pixels=1.25", "mip_kib=1"):
        draw(color, data, "invalid.png", 2, param+";")
    draw(image, image, "invalid.png", 2, "mip_pixels=0;")
    draw(data, color, "invalid.png", 2)
    before = color.read_bytes()
    bake(image, color, expect=2)
    assert before == color.read_bytes()
    for at in (0, 8, 24, 37, -1):
        damaged = bytearray(before)
        damaged[at] ^= 1
        color.write_bytes(damaged)
        draw(color, data, "invalid.png", 2)
    damaged = bytearray(before)
    damaged[struct.unpack_from("<I", before, 32)[0]] ^= 1
    color.write_bytes(damaged)
    log = draw(color, data, "fallback.png")
    assert "failed 1" in log and "refined 5" in log, log
    assert (root / "base.png").read_bytes() != (root / "fallback.png").read_bytes()


def scheduler(root):
    api = ct.CDLL(str(EXE.parent.parent / "lib/libtenon_native.so"))

    def call(name, result=ct.c_int, args=()):
        fn = getattr(api, "tenon_texture_" + name)
        fn.argtypes = [ct.c_int64, *args]
        fn.restype = result
        return fn

    attach = call("stream", args=(ct.c_int, ct.c_int, ct.c_char_p))
    want = call("demand", args=(ct.c_int, ct.c_int))
    advance = call("advance", args=(ct.c_int, ct.c_int))
    level = call("level", args=(ct.c_int, ct.c_int))
    metric = call("metric", ct.c_int64, (ct.c_int,))
    release = call("release", None)
    api.tenon_texture_create.restype = ct.c_int64
    file = root / "Leaf.tvt"
    bake(ROOT / "samples/meridian/assets/fern_02/opacity.png", file)
    copy = root / "Oak.tvt"
    copy.write_bytes(file.read_bytes())
    for _ in range(18):
        a = api.tenon_texture_create()
        try:
            assert a > 0 and not attach(a, 256, 0, os.fsencode(file))
            assert attach(a, 0, 0, os.fsencode(file)) and attach(a, 1, 2, os.fsencode(file))
            assert attach(a, 2, 0, os.fsencode(copy)) and metric(a, 7) == 2
            assert not advance(a, 42, 1) and not advance(a, 1000, 257)
            assert not want(a, 0, -1) and not want(a, 0, 8193)
            assert want(a, 1, 1024) and want(a, 2, 256)
            assert advance(a, 5600, 64) == 2 and level(a, 1, 2) == level(a, 0, 0)
            assert metric(a, 0) <= 5600 * 1024 and metric(a, 9) > 0
            assert want(a, 2, 1024) and advance(a, 5600, 64) == 2
            assert level(a, 0, 0) == 4 and level(a, 2, 0) == 0
            assert not metric(a, 5) and metric(a, 4) > 0
            assert want(a, 2, 1024) and advance(a, 5600, 64) == 1
            assert metric(a, 6) == 0
            assert advance(a, 43, 1) == 2 and metric(a, 0) == metric(a, 10) == 21844 * 2
        finally:
            release(a)
        assert metric(a, 0) == -1 and level(a, 0, 0) == -1


if __name__ == "__main__":
    check({"mipstream": rendering, "mipstream_compute": lambda root: rendering(root, "compute"),
           "mipstream_vk": lambda root: rendering(root, "vulkan"), "mip_budget": scheduler})
