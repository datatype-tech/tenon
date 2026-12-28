"""Inspect screenshot comparisons, including transparent pixels and CI gates."""
from base64 import b64decode
import json
import struct
import subprocess
import zlib

from common import EXE, check
from film_review import read


def png(w, h, data, channels, private=False, extra=b""):
    def chunk(tag, payload=b""):
        return struct.pack(">I", len(payload))+tag+payload+struct.pack(">I", zlib.crc32(tag+payload))

    header = struct.pack(">IIBBBBB", w, h, 8, 2 if channels == 3 else 6, 0, 0, 0)
    stream = b"".join(b"\0"+data[y*w*channels:(y+1)*w*channels] for y in range(h))
    packed = zlib.compress(stream+extra)
    labels = chunk(b"tEXt", b"path\0private/file.png") if private else b""
    return (b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR", header)+labels+chunk(b"IDAT", packed[:4])+
            chunk(b"IDAT", packed[4:])+chunk(b"IEND"))


def test(root):
    w, h = 7, 18
    n = w*h
    base, now = root / "base.png", root / "当前.PNG"
    before = bytes([21, 22, 25, 255])*n
    after = bytearray(before)
    after[1] += 2
    after[(3*w+2)*4] -= 6
    after[(16*w+5)*4+3] = 0
    after[(17*w+2)*4+3] = 0
    base.write_bytes(png(w, h, before[:3]*n, 3, private=True))
    now.write_bytes(png(w, h, after, 4))
    label = "</script><img src=x> 余晖"
    path = root / "review.html"
    args = ["--reference", base, "--label", label, "--add", base, "--reference", base, "--tolerance", 2]

    def invoke(out, *options, expect=0):
        p = subprocess.run([EXE, "film", now, "--review", *map(str, options), "-o", out],
                           text=True, capture_output=True, timeout=30)
        assert p.returncode == expect, (p.stdout, p.stderr)
        return json.loads(p.stdout) if "--json" in options and expect != 2 else None

    result = invoke(path, *args, "--pixels", "--max-changed", 2, "--json", expect=1)
    assert result["failed"] and result["schema"] == 1
    first, second = result["captures"]
    assert first == dict(label=label, width=w, height=h, tolerance=2, limit=2, changed=3, equal=n-4,
                         maximum=255, peak=[5, 16], mean=518/n, box=[2, 3, 6, 18], passed=False)
    assert second["changed"] == 0 and second["passed"] and second["peak"] is second["box"] is None
    original = path.read_bytes()
    assert label.encode() not in original and str(root).encode() not in original
    a, b = read(path)["shots"]
    assert a["capture"] and b["capture"] and a["label"] == label
    assert b64decode(a["images"]["raw"]) == png(w, h, before[:3]*n, 3)
    counts = a["stats"]["bins"]
    assert [counts[k] for k in (0, 2, 6, 255)] == [n-4, 1, 1, 2] and sum(counts) == n
    assert len(a["pixels"]) == 2
    actual = b"".join(zlib.decompress(b64decode(band)) for band in a["pixels"])
    assert actual == b"".join(before[k:k+4]+after[k:k+4] for k in range(0, len(before), 4))
    invoke(path, *args, expect=2)
    assert path.read_bytes() == original

    out = root / "checked.html"
    passed = invoke(out, *args, "--max-changed", 3, "--json")
    assert not passed["failed"] and all(x["passed"] for x in passed["captures"])
    assert not read(out)["shots"][0]["pixels"]
    report = invoke(root / "review-only.html", "--reference", base, "--tolerance", 255, "--json")
    data, = report["captures"]
    assert not data["changed"] and data["passed"] is data["box"] is None and data["maximum"] == 255

    bad, out = root / "bad.png", root / "bad.html"
    for extra in [(), ("--tolerance", -1), ("--max-changed", -1), ("--tolerance", 256),
                  ("--previous", now), ("--add", base), ("--add", "file.exr")]:
        invoke(out, *(("--reference", base) if extra else ()), *extra, expect=2)
        assert not out.exists()
    for blob in (b"", png(1, 1, b"abc", 3), base.read_bytes()[:-5], base.read_bytes()+b"tail",
                 png(w, h, before, 4, extra=b"x"), now.read_bytes()[:-1]+b"\0"):
        bad.write_bytes(blob)
        invoke(out, "--reference", bad, expect=2)
        assert not out.exists()


check({"film_diff": test})
