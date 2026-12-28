"""Round trip the native film with no OpenEXR or graphics runtime on the reader."""
import json
import os
import struct
import subprocess

from common import AOVS, EXE, check, pfm, png, run


def develop(file, *args, expect=0):
    env = dict(os.environ, VK_DRIVER_FILES="/nonexistent-tenon-icd", SDL_VIDEODRIVER="invalid")
    result = subprocess.run([EXE, "film", file, *map(str, args)], env=env,
                            capture_output=True, text=True, timeout=60)
    assert result.returncode == expect, (args, result.stdout, result.stderr)
    return result.stdout


def inspect(data, w, h):
    assert struct.unpack_from("<II", data) == (20000630, 2)
    attrs = {}
    start = 8
    while data[start]:
        k, t, _ = data[start:].split(b"\0", 2)
        start += len(k) + len(t) + 2
        size, = struct.unpack_from("<I", data, start)
        attrs[k] = t, data[start+4:start+4+size]
        start += 4 + size
    assert attrs[b"compression"] == (b"compression", b"\0")
    assert attrs[b"dataWindow"] == (b"box2i", struct.pack("<4i", 0, 0, w-1, h-1))
    t, payload = attrs[b"channels"]
    assert t == b"chlist"
    names = []
    while payload != b"\0":
        name, payload = payload.split(b"\0", 1)
        assert struct.unpack_from("<4i", payload) == (2, 0, 1, 1)
        payload = payload[16:]
        names.append(name.decode())
    assert names == sorted("B G R Z albedo.B albedo.G albedo.R motion.X motion.Y normal.X "
                           "normal.Y normal.Z id roughness previousZ specularDistance variance".split())
    offsets = struct.unpack_from(f"<{h}Q", data, start+1)
    for y, offset in enumerate(offsets):
        assert offset == start+1+8*h+y*(8+68*w)
        assert struct.unpack_from("<II", data, offset) == (y, 68*w)
    assert offsets[-1]+8+68*w == len(data)
    variance = [a for off in offsets for a in struct.unpack_from(f"<{w}f", data, off+8+64*w)]
    assert min(variance) >= 0 and 0 < max(variance) < 4096
    return start+1, offsets[0]+8


def roundtrip(root, backend):
    w, h = 107, 61
    film = root / "帧 light" / "原始.exr"
    initial = root / "initial.png"
    after = root / "after.png"
    opts = ("--width", w, "--height", h, "--quality", "photo", "--spp", 5, "--bounces", 3,
            "--contrast", 1.2, "--temperature", -.43, "--bloom", .35, "--vignette", .1,
            "--exposure", .61, "--focus", 3.2, "--aperture", .04, "--tone", "aces")
    run(*opts, "-o", initial, "--save-film", film, "--aov-dir", root / "a",
        backend=backend, allow_skip=backend != "cpu")
    original = film.read_bytes()
    table, row = inspect(original, w, h)
    info = json.loads(develop(film, "--info"))
    assert (info["width"], info["height"], info["spp"], info["bounces"]) == (w, h, 5, 3)
    assert info["displayEV"] == .61 and info["tone"] == 1 and info["denoiser"] == 2
    develop(film, "-o", after, "--aov-dir", root / "b")
    png(after, w, h)
    assert initial.read_bytes() == after.read_bytes()
    for name in AOVS:
        path = name + ".pfm"
        assert (root / "a" / path).read_bytes() == (root / "b" / path).read_bytes()
    raw = root / "raw.pfm"
    develop(film, "-o", raw, "--denoiser", "off", "--neutral")
    color = pfm(raw, w, h, 3)
    for y in range(h):
        for k in range(3):
            rgb = struct.unpack_from(f"<{w}f", original, row+y*(8+68*w)+(2-k)*w*4)
            begin = (h-1-y)*w*3+k
            assert tuple(color[begin:begin+3*w:3]) == rgb
    develop(film, "-o", after, "--grade-ev", -1, "--bloom", 0, "--tone", "filmic", "--aa", "fxaa")
    assert initial.read_bytes() != after.read_bytes()
    assert film.read_bytes() == original
    # The optional export must not perturb the actual spatial filter on either backend.
    base = (*opts, "--denoiser", "spatial", "--width", 523, "--height", 13)
    run(*base, "-o", initial, backend=backend)
    second = root / "spatial.exr"
    run(*base, "-o", after, "--save-film", second, backend=backend)
    assert initial.read_bytes() == after.read_bytes()
    develop(second, "-o", after)
    if backend == "cpu":
        assert initial.read_bytes() == after.read_bytes()
        reject(root, film, original, table, row)
        consistency(root)
    move = root / "moving.exr"
    run(*opts, "--frames", 2, "--orbit", 8, "--shutter", 270, "--aa", "fxaa",
        "--filter", "convex", "--filter-strength", 66, "--save-film", move,
        "-o", initial, backend=backend)
    info = json.loads(develop(move, "--info"))
    assert (info["shutter"], info["fxaa"], info["filter"], info["strength"]) == (270, 1, 1, 66)
    develop(move, "-o", after)
    assert initial.read_bytes() == after.read_bytes()
    develop(move, "-o", after, "--shutter", 0)
    assert initial.read_bytes() != after.read_bytes()
    moments(root, backend)


def moments(root, backend):
    # Each ray sees a unit emitter or black. At n samples the variance of the
    # mean is p*(1-p)/(n-1), even where the filter overlaps its second tile.
    chart = root / "Steps.tnm"
    chart.write_text("""level Steps {
        entity Lens { type=camera; pos=0,0,0; target=0,0,-3; fov=48; }
        entity Sky { type=sky; horizon=0,0,0; zenith=0,0,0; ground=0,0,0; }
        entity Lamp { type=box; pos=0,10,-3; size=200,20,0.01; emission=1,1,1; color=0,0,0; }
    }""")
    w, h = 529, 11
    raw = root / "steps.exr"
    base = ("--scene", chart, "--width", w, "--height", h, "--quality", "photo",
            "--bounces", 0, "--denoiser", "spatial", "--save-film", raw, "-o", root / "steps.png")
    run(*base, "--ssaa", 2, "--spp", 2, backend=backend)
    data = raw.read_bytes()
    _, first = inspect(data, w, h)
    sampled = set()
    for y in range(h):
        row = first + y * (8 + 68*w)
        red = struct.unpack_from(f"<{w}f", data, row+8*w)
        variance = struct.unpack_from(f"<{w}f", data, row+64*w)
        for x, (value, noise) in enumerate(zip(red, variance)):
            assert abs(noise-value*(1-value)/7) < 1e-6, (x, y, value, noise)
            if noise > 1e-6:
                sampled.add(x)
    assert {510, 511, 512, 513} <= sampled
    raw.unlink()
    run(*base, "--spp", 1, backend=backend)
    data = raw.read_bytes()
    for y in range(h):
        offset = first + y * (8 + 68*w) + 64*w
        assert data[offset:offset+4*w] == bytes(4*w)


def consistency(root):
    # Identical radiance, geometry, material and sample count. Only the per-path
    # distribution changes. A steady highlight must survive, a single hot path
    # should be smoothed into the surrounding surface.
    source, dest = root / "light.exr", root / "value.pfm"
    w, h = 33, 33
    run("--width", w, "--height", h, "--quality", "photo", "--aperture", 0,
        "--save-film", source, "-o", root / "lit.png")
    data = bytearray(source.read_bytes())
    _, row = inspect(bytes(data), w, h)
    fields = (.10, .10, .10, 3, .6, .6, .6, 4, 0, 0, 0, 0, 1, 0, .35, 4, 0)
    for y in range(h):
        for k, value in enumerate(fields):
            struct.pack_into(f"<{w}f", data, row+y*(8+68*w)+4*w*k, *([value]*w))
    center = row+(h//2)*(8+68*w)+4*(w//2)
    for k in range(3):
        struct.pack_into("<f", data, center+4*w*k, 1.5)
    for noise in (0, 1.96):
        struct.pack_into("<f", data, center+4*w*16, noise)
        source.write_bytes(data)
        develop(source, "--neutral", "-o", dest)
        value = pfm(dest, w, h, 3)[3*(w*h//2)]
        assert (value > 1.45 if noise == 0 else .09 < value < .14), value


def reject(root, file, data, table, row):
    out = root / "never.png"
    for extra in [("--save-film", file), ("--save-film", "x.bin"),
                  ("--save-film", root / "new.exr", "--gi", "probes")]:
        run(*extra, "-o", out, expect=2)
    assert file.read_bytes() == data
    for args in [("--aa", "taa"), ("--vignette", 2), ("--denoiser", "fake"), ("--foo", 0)]:
        develop(file, "-o", out, *args, expect=2)
    bad = root / "bad.exr"
    for invalid in [data[:-1], data+b"x", data[:table], data[:row],
                    data.replace(b"normal.Y", b"normal.X", 1),
                    data[:table]+bytes(8)+data[table+8:],
                    data[:row]+struct.pack("<f", float("nan"))+data[row+4:],
                    data[:row-8]+bytes(8)+data[row:]]:
        bad.write_bytes(invalid)
        develop(bad, "-o", out, expect=2)
    assert not out.exists()


check(dict(film=lambda p: roundtrip(p, "cpu"), film_vk=lambda p: roundtrip(p, "vulkan"),
           film_compute=lambda p: roundtrip(p, "compute")))
