"""Compare the offline viewer's archived data against real CLI outputs."""
from base64 import b64decode, b64encode
from hashlib import sha256
import json
import re
import subprocess
import zlib

from common import check, EXE, pfm, run


def invoke(path, *args, expect=0):
    p = subprocess.run([EXE, "film", path, *map(str, args)], text=True, capture_output=True, timeout=60)
    assert p.returncode == expect, (p.stdout, p.stderr)


def read(path):
    text = path.read_text(encoding="utf-8")
    for kind in ("style", "script"):
        content = re.search(f"<{kind}>(.*?)</{kind}>", text, re.S).group(1)
        checksum = b64encode(sha256(content.encode()).digest()).decode()
        assert f"'sha256-{checksum}'" in text
    assert '<script src' not in text
    return json.loads(re.search('<script type="application/json" id="data">(.*?)</script>', text, re.S).group(1))


def test(root):
    w, h = 59, 37
    photo, reference = root / "测试.exr", root / "clear.exr"
    old, changed = root / "existing.png", root / "second.exr"
    report = root / "资料" / "test.html"
    args = ("--width", w, "--height", h, "--quality", "photo", "--save-film")
    run(*args, photo, "--spp", 4, "-o", old)
    run(*args, reference, "--spp", 24, "-o", root / "ref.png")
    run(*args, changed, "--spp", 1, "--orbit", 12, "--frames", 2, "-o", root / "next.png")
    label = "夕照</script> <img src='field'>"
    options = ("--review", "--label", label, "--previous", old, "--reference", reference,
               "--add", changed, "--reference", reference, "--pixels", "-o", report)
    invoke(photo, *options)
    snapshot = report.read_bytes()
    assert label.encode() not in snapshot and str(root).encode() not in snapshot
    data = read(report)
    a, b = data["shots"]
    assert len(data["planes"]) == 17 and data["band"] == 16
    assert a["label"] == label and a["target"] == 24 and a["count"] == 4
    assert a["stats"]["mismatch"] == 0 and sum(a["stats"]["bins"]) == w*h
    assert b["stats"]["mismatch"] > 0 and b["stats"]["bins"] is None
    assert "noise" not in b["images"] and b["label"] == changed.stem
    assert set(a["images"]) == {"raw", "filtered", "previous", "reference", "depth", "noise",
                                "id", "albedo", "roughness", "specular_distance", "motion", "normal"}
    assert b64decode(a["images"]["previous"]) == old.read_bytes()
    assert b64decode(a["images"]["filtered"]) == old.read_bytes()
    rows = photo.read_bytes()[-h*(w*68+8):]
    expected = b"".join(rows[y*(w*68+8)+8:(y+1)*(w*68+8)] for y in range(h))
    assert len(a["pixels"]) == 3
    assert b"".join(zlib.decompress(b64decode(part)) for part in a["pixels"]) == expected

    def raw(path, mode="off"):
        out = root / "linear.pfm"
        invoke(path, "--neutral", "--denoiser", mode, "-o", out)
        return pfm(out, w, h, 3)

    target = raw(reference)
    for field, values in [("raw", raw(photo)), ("filtered", raw(photo, "atrous"))]:
        error = sum(abs(x-y) for x, y in zip(values, target)) / len(target)
        assert abs(a["stats"][field]-error) < 1e-12

    invoke(photo, *options, expect=2)
    assert snapshot == report.read_bytes()
    basic = root / "single.html"
    invoke(photo, "--review", "-o", basic)
    one, = read(basic)["shots"]
    assert not one["pixels"] and not one["target"] and "reference" not in one["images"]
    assert "raw" not in one["stats"] and "previous" not in one["images"]

    tiny = root / "tiny.exr"
    run("--width", 3, "--height", 1, "--save-film", tiny, "-o", root / "tiny.png")
    bad = root / "bad.html"
    for extra in [("--add", old), ("--previous", photo), ("--reference", tiny), ("--reference", old),
                  ("--previous", root / "tiny.png"), ("--label", ""), ("--label", "a", "--label", "b")]:
        invoke(photo, "--review", *extra, "-o", bad, expect=2)
        assert not bad.exists()


if __name__ == "__main__":
    check({"film_review": test})
