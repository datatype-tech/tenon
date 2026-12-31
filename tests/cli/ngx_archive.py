"""Check diagnostic frame capture through a Vulkan test module, without claiming DLSS output."""
from pathlib import Path
import re
import os
import subprocess
import sys
import tempfile
import zlib

from common import ROOT, png

sys.path.insert(0, str(ROOT / "editor"))
from ide import native_sequence as review


def first_pixel(path):
    raw = path.read_bytes()
    data = bytearray()
    start = 8
    while start < len(raw):
        size = int.from_bytes(raw[start:start+4], "big")
        if raw[start+4:start+8] == b"IDAT":
            data.extend(raw[start+8:start+8+size])
        start += 12 + size
    return tuple(zlib.decompress(data)[1:4])


def verify(root):
    env = dict(os.environ, TENON_NGX_TRACE="1")
    result = subprocess.run([*sys.argv[1:], root], env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, timeout=90, text=True)
    if result.returncode == 77:
        raise SystemExit(77)
    assert result.returncode == 0, result.stdout
    pairs = [(serial, slot) for serial in (2, 5) for slot in range(1, 6)]
    records = re.findall(r"Tenon NGX: archived serial=(\d+) slot=(\d+)", result.stdout)
    assert [(int(i), int(s)) for i, s in records] == pairs, result.stdout
    expected = [root / f"frame_{serial-1:06}.g{slot}.png" for serial, slot in pairs]
    assert sorted(root.iterdir()) == expected
    for path in expected:
        png(path, 32, 32)
        assert first_pixel(path) == (53, 100, 229)
    sequence = root / "frames"
    sequence.mkdir()
    raw = expected[0].read_bytes()
    for path in expected:
        path.rename(sequence / path.name)
    for i in range(5):
        (sequence / f"frame_{i:06}.png").write_bytes(raw)
    capture = [0, 5, 0, 0, 5]
    take = review.collect(root, 1, 5, (32, 32), raw, capture, result.stdout)
    assert take["interpolation"] and len(take["frames"]) == 15
    assert [(r["index"] + 1, r["slot"]) for r in take["frames"] if "slot" in r] == pairs
    assert take["frames"][-1] == {"index": 4}
    for bad in (result.stdout.replace("slot=3", "slot=5", 1), "", result.stdout + result.stdout):
        try:
            review.collect(root, 1, 5, (32, 32), raw, capture, bad)
        except ValueError:
            continue
        raise AssertionError("accepted inconsistent interpolation order")
    for width in (320, 640, 960, 1280, 1600, 1920):
        size = width, width * 9 // 16
        for factor in (2, 3, 4, 5, 6, '"auto"'):
            request = dict(review=True, action="render", reviewGenerated=True, backend="dlss", window=True,
                           graphics='{"frame_generation":' + str(factor) + '}')
            args = []
            step = review.plan(request, 120, size, root, args)
            slots = 1 + len(range(0, 119, step)) * (factor if type(factor) is int else 6)
            assert args[:2] == ["--sequence-generated", "on"]
            assert slots <= 32 and slots * size[0] * size[1] <= review.MAX_PIXELS * 2
    print("Verified 10 marked interpolation images, reset and pause gaps, 36 capture budgets")


with tempfile.TemporaryDirectory(prefix="tenon capture ") as folder:
    verify(Path(folder))
