"""Bake a static glTF and inspect its camera-dependent ray geometry and I/O."""
import ctypes as ct
import json
import os
import re
import struct
import subprocess

from common import EXE, ROOT, check, png, run

source = ROOT / "samples/meridian/assets/marble_bust_01/marble_bust_01.gltf"
args = ("--width", 192, "--height", 108, "--spp", 1, "--bounces", 0)
lens = """level Marble {
    entity Camera { type=camera; pos=0,0.25,0.87; target=0,0.22,0; fov=37; }
    entity Sun { type=sun; direction=-0.53,-0.83,-0.53; color=1.8,1.55,1.32; }
"""


def cluster(*params, status=0):
    cmd = [EXE, "cluster", source, *params]
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    assert p.returncode == status, (cmd, p.returncode, p.stdout, p.stderr)
    return p.stdout + p.stderr


def eviction(asset, entries):
    """Switch focus between sibling branches using room for only one pair."""
    lib = ct.CDLL(str(EXE.parent.parent / "lib/libtenon_native.so"))
    def bind(name, result, *inputs):
        fn = getattr(lib, "tenon_pages_" + name)
        fn.restype, fn.argtypes = result, inputs
        return fn
    i, h = ct.c_int32, ct.c_int64
    load = bind("open", h, ct.c_char_p, i, i)
    close = bind("close", None, h)
    request = bind("request", i, h, i)
    begin = bind("begin", i, h)
    metric = bind("metric", h, h, i)
    total = bind("total", h, i)
    def cost(index):
        e = entries[index]
        return 40 * e[9] + 12 * e[10]
    def pair(index):
        return sum(cost(j) for j in entries[index][5:7])
    root = len(entries) - 1
    a, b = entries[root][5:7]
    size = (cost(root) + pair(root) + max(pair(a), pair(b)) + 1023) // 1024
    path = os.fsencode(asset)
    assert load(path, 1, 1) == 0 and load(path, size, 0) == 0
    key = load(path, size, 4)
    assert key > 0 and metric(key, 10) == 0 and total(0) == len(entries)
    for focus, other in [(a,b), (b,a), (a,b)]:
        assert begin(key) and request(key, focus) == -1
        assert request(key, root) == request(key, focus) == 1
        assert request(key, other) == 0 and metric(key, 9) == 1
        assert total(2) == metric(key, 2) <= size * 1024
        count = metric(key, 5)
        assert request(key, focus) == 1 and metric(key, 5) == count
    assert total(7) >= 2
    close(key)
    new = load(path, size, 1)
    assert new > 0 and key != new and begin(key) == 0 and metric(key, 0) == -1
    close(new)
    assert total(0) == 0


def priority(tmp, asset, show):
    """Both roots and one child pair fit. Reversing insertion order must keep the near split."""
    other = tmp / "Near.tvg"
    other.write_bytes(asset.read_bytes())
    parts = {"Near": (other.name, "-0.08,0,0"), "Far": (asset.name, "0.48,0,-2.1")}
    path = tmp / "Budget.tnm"
    start = lens.replace("level Marble", "level Budget")
    for order, want in ((("Far", "Near"), ["1", "3"]), (("Near", "Far"), ["3", "1"])):
        for hidden in (False, True):
            entities = []
            for name in order:
                src, position = parts[name]
                if hidden and name == "Far":
                    position = "0,0,2"
                entities.append(f'entity {name} {{ type=paged; src="{src}"; pos={position}; '
                                'cache_kib=4096; load_pages=65535; gpu_kib=876; error_px=0.0001; }\n')
            path.write_text(start+"".join(entities)+"}\n")
            log = show(path)
            assert re.findall(r"pages (\d+)/525", log) == want and "geometry slots 146/146" in log, log


def test(tmp, backend):
    path = tmp / "Marble.tnm"
    target = tmp / "image.png"
    asset = tmp / "雕像.tvg"
    msg = cluster("--part", "0", "-o", asset)
    assert "525 pages" in msg and "2196 proxy triangles" in msg, msg

    def show(file, *options, expect=0):
        return run(*args, "--scene", file, *options, "-o", target, expect=expect,
                   backend=backend, allow_skip=backend != "cpu")
    def scene(cache=4096, rate=65535, threshold=0, copies=1, gpu=98304, shared=None):
        target = '' if shared is None else f'gpu_pool_kib={shared}; '
        meshes = [f'entity Stone{x} {{ type=paged; src="{asset.name}"; pos={x*0.2},0,0; '
                  f'cache_kib={cache}; gpu_kib={gpu}; {target}load_pages={rate}; error_px={threshold}; }}\n'
                  for x in range(copies)]
        path.write_text(lens + "".join(meshes) + "}\n")
        return path
    def counts(file, frames=1, *options):
        log = show(file, "--frames", frames, *options)
        png(target, 192, 108)
        a = re.search(r"model triangles (\d+)/(\d+)", log)
        b = re.search(r"pages (\d+)/525 \| resident (\d+)/(\d+) bytes \| reads (\d+).*"
                      r"evicted (\d+) \| pending (\d+) \| limited (\d+)", log)
        assert a and b, log
        drawn, source, pages, used, budget, reads, evicted, pending, limited = (
            int(v) for v in a.groups()+b.groups())
        assert 0 < used <= budget and pages == reads and evicted == 0, log
        return drawn, source, pages, pending, limited

    trace = tmp / "pages.json"
    assert counts(scene(120), 2, "--trace", trace) == (2196, 17456, 1, 0, 1)
    events = json.loads(trace.read_bytes())["traceEvents"]
    stats = [e["args"] for e in events if e["name"] == "trace"]
    assert len(stats) == 2 and all(r["pages"] == 525 and r["resident"] == 1 for r in stats)
    assert all(r["pageReads"] == 1 and r["pageBytes"] <= r["pageBudget"] == 120*1024 for r in stats)
    if backend != "cpu":
        assert stats[0]["pool"]["binding"] > 0 and stats[0]["pool"]["written"] > 0
    assert counts(scene()) == (17456, 17456, 525, 0, 0)
    # The 2196-triangle root occupies 69 blocks of 32 triangles. Prepay
    # both roots even if the first instance wants the complete tree.
    assert counts(scene(gpu=414)) == (2196, 17456, 1, 0, 0)
    assert counts(scene(gpu=828, copies=2))[:3] == (4392, 34912, 1)
    assert "constrained 2" in show(scene(gpu=828, copies=2))
    assert counts(scene(shared=1, copies=2))[:3] == (4392, 34912, 1)
    if backend != "cpu":
        telemetry = show(scene(shared=1000), "--frames", 2)
        assert "GPU binding " in telemetry and "gpu_pool_kib 1000" in telemetry, telemetry
    assert 2196 < counts(asset)[0] <= 17456
    if backend != "cpu":
        return
    priority(tmp, asset, show)
    assert "gpu_kib cannot fit" in show(scene(gpu=827, copies=2), expect=1)
    for invalid in [0, 8.4, 16777217]:
        show(scene(shared=invalid), expect=2)
    for invalid in [0, 8.4, 98305]:
        show(scene(gpu=invalid), expect=2)
    raw = asset.read_bytes()
    assert "17456 triangles" in cluster("--list")
    cluster("-o", asset, status=2)
    assert asset.read_bytes() == raw
    for index in ("-1", "2", "0.5", "x"):
        cluster("--part", index, "-o", tmp / "out.tvg", status=2)
        assert not (tmp / "out.tvg").exists()
    assert counts(scene(rate=1)) == (2196, 17456, 2, 1, 0)
    second = counts(scene(rate=1), 2)
    assert second[0] > 2196 and second[2] == 3 and second[3] > 0
    assert counts(scene(rate=1, copies=2))[:3] == (4392, 34912, 2)
    assert counts(scene(), 1, "--detail-px", 32)[0] < 17456
    for cache, rate in [(1, 12), (120.5, 1), (1024, 0), (1024, 5.5)]:
        show(scene(cache, rate), expect=2)
    entries = [struct.unpack_from("<5f8I", raw, 20+52*i) for i in range(525)]
    eviction(asset, entries)

    # A broken fine page is discovered only when requested. The root and
    # directory are mandatory even for viewers with tiny streaming budgets.
    for offset in (0, 54, entries[-1][7]):
        broken = bytearray(raw)
        broken[offset] ^= 1
        asset.write_bytes(broken)
        assert "cannot open virtual mesh" in show(asset, expect=2)
    broken = bytearray(raw)
    broken[entries[entries[-1][5]][7]] ^= 1
    asset.write_bytes(broken)
    assert counts(scene(120))[0] == 2196
    show(scene(), expect=1)
    asset.write_bytes(raw[:-20])
    show(asset, expect=2)


check({"virtual": lambda tmp: test(tmp, "cpu"),
       "virtual_compute": lambda tmp: test(tmp, "compute"),
       "virtual_vk": lambda tmp: test(tmp, "vulkan")})
