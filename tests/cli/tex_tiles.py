"""Coverage, page affinity, accounting and recovery for the TVT2 ray samplers."""
import ctypes as ct
import json
import os
import re
import struct
import subprocess

from common import check, run, pfm, EXE
from mipstream import gradient


def bake(root, space="srgb"):
    source = root / "ramp.png"
    source.write_bytes(gradient())
    result = root / (space + ".tvt")
    text = subprocess.check_output([EXE, "mipmap", source, "--space", space, "--tiles", "-o", result],
                                   text=True, timeout=60)
    assert "TVT2 257x131" in text
    return result


def coverage(mips):
    probe = mips["coverage"]
    assert not probe["omitted"] and len(probe["maps"]) == 2
    states = ""
    for i, image in enumerate(probe["maps"]):
        assert image["id"] == i and image["width"] == 257 and image["height"] == 131
        runs = image["runs"]
        assert re.fullmatch(r"([1-9][0-9]*[xrwlf])+", runs)
        decoded = "".join(key * int(n) for n, key in re.findall(r"([0-9]+)(.)", runs))
        assert len(decoded) == 23
        states += decoded
    for mark, key in zip("rwlf", ("tiles", "tilePending", "tileLimited", "failed")):
        assert states.count(mark) == mips[key], (states, mips)


def render(root, backend):
    color, data = bake(root), bake(root, "linear")
    scene = root / "Grid.tnm"

    lens = "pos=0.5,-0.5,2; target=0.5,-0.5,0; fov=45;"
    size, surface = "3,3,0.2", "alpha=mask; cutoff=0.4;"

    def draw(label, opts, frames=1, expect=0):
        if opts is None:
            base = rough = "ramp.png"
            opts = ""
        else:
            base, rough = color.name, data.name
        scene.write_text(f"""level Grid {{
            entity Camera {{ type=camera; {lens} }}
            entity Sun {{ type=sun; direction=0.2,-0.4,-1; color=1.8,1.55,1.32; }}
            entity Wall {{ type=box; size={size}; color=1,1,1; scale=1; {surface}
                albedo_map="{base}"; emissive_map="{base}"; metal_rough_map="{rough}";
                occlusion_map="ramp.png"; {opts} }}
        }}""")
        out, trace = root / (label+".pfm"), root / (label+".json")
        log = run("--scene", scene, "--width", 161, "--height", 91, "--anisotropy", 4,
                  "--spp", 1, "--bounces", 0, "--frames", frames, "--no-denoise",
                  "--trace", trace, "-o", out, backend=backend, allow_skip=True, expect=expect)
        if expect:
            return log
        events = json.loads(trace.read_bytes())["traceEvents"]
        stats = [q["args"] for q in events if q["name"] == "trace"]
        surveys = [q["mips"] for q in stats if "mips" in q]
        for mips in surveys:
            coverage(mips)
        return pfm(out, 161, 91, 3), surveys, stats

    original, _, _ = draw("original", None)
    full, m, stats = draw("whole", "mip_pixels=512; mip_blocks=13;", 5)
    assert original == full and all(im["runs"] == "23r" for im in m[-1]["coverage"]["maps"])
    assert [s["tiles"] for s in m] == [13, 26, 39, 46, 46], m
    assert [s["tilePending"] for s in m] == [33, 20, 7, 0, 0]
    assert all(s["count"] == 2 and s["tableBytes"] == 184 and s["spent"] <= 13 for s in m)
    assert m[-1]["spent"] == 0 and m[-1]["failed"] == 0
    if backend != "cpu":
        gpu = [s["buffers"] for s in stats]
        assert gpu[-1]["textureWritten"] == gpu[-1]["textureCopied"] == 0, gpu[-1]
        assert any(b["textureCopied"] for b in gpu)
        assert all(b["textureWritten"] < b["texture"] for b in gpu[1:])
    patch, region, _ = draw("patch", "mip_pixels=512; mip_blocks=64; mip_focus=0.5,0.5,0.12;")
    tail, roots, _ = draw("root", "mip_pixels=0;")
    assert region[0]["tiles"] == 14 and not region[0]["tilePending"]
    assert 0 < roots[0]["bytes"] < region[0]["bytes"] < m[-1]["bytes"]
    assert not roots[0]["tiles"] and tail != patch and full != patch
    # Absolute world coordinates (0.5,-0.5,0) project to UV (0.5,0.5).
    for y in range(35, 56):
        k = 3*(161*y+70)
        assert full[k:k+63] == patch[k:k+63], (backend, y)
    _, limited, _ = draw("tight", "mip_pixels=512; mip_blocks=256; mip_kib=64;")
    assert limited[0]["bytes"] <= 65536 and limited[0]["tileLimited"] > 0
    for name, lens, size, surface in (
        ("close", "pos=0.15,-0.2,0.34; target=0.15,-0.2,0; fov=9;", size, surface),
        ("lens", "pos=0.19,-0.2,0.25; target=0.19,-0.2,0; fov=7; aperture=0.12; focus=1;",
         size, surface),
        ("wrap", "pos=0,0,1.7; target=0,0,0; ortho=0.10;", size, surface),
        ("small", "pos=0,0,0.72; target=0,0,0; fov=30;", "0.10,0.08,0.01", surface),
        ("floor", "pos=-0.31,0.32,0.27; target=-0.33,0,0.27; up=0,0,-1; fov=17;",
         "3,0.02,3", ""),
        ("far", "pos=0.3,2.5,2; target=0,0,0; fov=40;", size, ""),
    ):
        expected, _, _ = draw(name+"-raw", None)
        actual, views, _ = draw(name, "mip_blocks=256;")
        assert actual == expected, (backend, name, views)
        assert 0 < views[0]["tiles"] < 46 and not views[0]["tilePending"], (name, views)
    if backend == "cpu":
        for opt in ("mip_focus=0.5,0.5,1.1;", "mip_focus=-0.1,0.7,0.2;", "mip_focus=0.2,0.3;"):
            draw("bad", opt, expect=2)


def cache(root):
    source = bake(root)
    api = ct.CDLL(str(EXE.parent.parent / "lib/libtenon_native.so"))
    i, l, f = ct.c_int, ct.c_int64, ct.c_double

    def bind(name, result, *args):
        fn = getattr(api, "tenon_texture_" + name)
        fn.argtypes, fn.restype = args, result
        return fn

    attach = bind("stream", i, l, i, i, ct.c_char_p)
    focus = bind("focus", i, l, i, i, f, f, f)
    advance = bind("advance", i, l, i, i)
    metric = bind("metric", l, l, i)
    release = bind("release", None, l)
    create = bind("create", l)
    survey = api.tvt_probe
    survey.argtypes, survey.restype = [l, ct.c_char_p], ct.c_bool
    buffer = ct.create_string_buffer(8192)
    data = bytearray(source.read_bytes())
    fine = struct.unpack_from("<I", data, 32)[0]
    tail = struct.unpack_from("<I", data, 32+23*12)[0]
    broken = root / "damaged.tvt"
    for at in [12, 28, 35, tail+1, len(data)-1]:
        a = create()
        copy = data.copy()
        copy[at] ^= 1
        broken.write_bytes(copy)
        assert not attach(a, 0, 0, os.fsencode(broken))
        release(a)
    for damaged in (False, True):
        a = create()
        try:
            copy = data.copy()
            if damaged:
                copy[fine+2] ^= 1
            broken.write_bytes(copy)
            for mat in (0, 1):
                assert attach(a, mat, 0, os.fsencode(broken))
            assert not focus(a, 0, 512, .2, float("nan"), 0)
            assert not advance(a, 3, 1)
            assert focus(a, 0, 512, .15, .2, .05)
            assert advance(a, 300, 1) == 2 and metric(a, 14) == 2
            assert focus(a, 0, 512, .15, .2, .05)
            assert advance(a, 300, 8) == 2
            assert metric(a, 8) == damaged and metric(a, 13) == 3-damaged
            assert metric(a, 0) == 44440-16384*damaged
            assert focus(a, 0, 512, .15, .2, .05)
            assert focus(a, 1, 512, .75, .2, .05)
            assert advance(a, 300, 256) == 2 and metric(a, 13) > 3
            assert focus(a, 1, 512, .5, .5, 1)
            assert advance(a, 300, 256) == 2
            assert metric(a, 13) == 23-damaged and metric(a, 8) == damaged
            assert survey(a, buffer)
            probe = json.loads(buffer.value)
            assert not probe["omitted"] and probe["maps"][0]["runs"] == ("1f22r" if damaged else "23r")
            assert metric(a, 7) == 1 and metric(a, 12) == 92
            assert focus(a, 0, 512, .5, .5, 1)
            assert advance(a, 300, 1) == 1 and metric(a, 6) == 0
            assert advance(a, 4, 1) == 2 and metric(a, 13) == 0
            assert metric(a, 0) == metric(a, 10) == 3224
        finally:
            release(a)

    # Many independent maps can exhaust the debug output while the atlas
    # remains valid. Never split a run or a JSON object at the size cap.
    a = create()
    try:
        for mat in range(160):
            file = root / f"ink{mat}.tvt"
            file.write_bytes(data)
            assert attach(a, mat, 0, os.fsencode(file))
            assert focus(a, mat, 512, .15, .2, .05)
        assert advance(a, 8192, 8) == 2 and survey(a, buffer)
        probe = json.loads(buffer.value)
        assert probe["omitted"] > 0 and probe["omitted"] + len(probe["maps"]) == 160
        assert metric(a, 13) == 8 and metric(a, 14) == 160*3-8
    finally:
        release(a)


check({"tex_tiles": lambda p: render(p, "cpu"), "tex_tiles_vk": lambda p: render(p, "vulkan"),
       "tex_tiles_compute": lambda p: render(p, "compute"), "tile_cache": cache})
