"""Score real ZIP files with known frame phases, colour steps and sparse references."""
from hashlib import sha256
import json
import math
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import zlib

EXE = Path(sys.argv[1]).resolve()


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def image(width, height, channel):
    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    # Pixel (9, 8) belongs to the partial block in the bottom right.
    rows = bytearray(height*(1+3*width))
    rows[-3] = channel
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(rows))
            + chunk(b"IEND", b""))


def archive(path, series, slots=0, stride=1, size=(10, 9), change=None):
    w, h = size
    frames, entries = [], {}
    draws = len(series)-slots
    for i, color in enumerate(series):
        slot = i if 0 < i <= slots else 0
        index = 0 if not i else 1 if slot else i-slots
        if index % stride and index != draws-1:
            continue
        suffix = f".g{slot}" if slot else ""
        name = f"frame_{index:06}{suffix}.png"
        item = dict(file=name, index=index, input=f"{w}x{h}", ms=None, source="rendered")
        if slot:
            item.update(input=None, source="generated", slot=slot, slots=slots)
        frames.append(item)
        entries[name] = image(w, h, color)
    doc = dict(version=1, width=w, height=h, backend="cpu", orbit=False, rendered=draws, generated=slots,
               stride=stride, images="rendered-and-generated" if slots else "rendered", items=frames)
    if change:
        change(doc, entries)
    entries["review.json"] = json.dumps(doc).encode()
    with ZipFile(path, "w") as dest:
        for name, data in entries.items():
            dest.writestr(name, data)


def inspect(root):
    ref = root/"原始.zip"
    take = root/"插帧 位置.zip"
    out = root/"score.json"
    archive(ref, [0, 0, 0, 0])
    archive(take, [0, 120, 90, 0], 2)

    def run(*flags, ok=True, published=True, fresh=True):
        if fresh:
            out.unlink(missing_ok=True)
        task = subprocess.run([EXE, "qualify", "score", take, "--reference", ref, *flags, "-o", out],
                              text=True, capture_output=True, timeout=20)
        assert (task.returncode == 0) == ok and "Traceback" not in task.stderr, (flags, task.stdout, task.stderr)
        assert out.is_file() == published, (flags, task.stdout, task.stderr)
        if published:
            return json.loads(out.read_text())

    doc = run("--scale", "3")
    assert doc["check"]["status"] == "pass" and doc["generated"]["pairs"] == doc["rendered"]["pairs"] == 2
    assert doc["sha256"]["reference"] == sha256(ref.read_bytes()).hexdigest()
    assert [r["reference"]["index"] for r in doc["rows"]] == [0, 1, 2, 3]
    assert doc["summary"]["worst"] == 1 and doc["summary"]["peak"] == 120
    assert doc["summary"]["worstBlock"]["mae"] == 20
    assert doc["summary"]["worstBlock"]["x"] == 8 and doc["summary"]["worstBlock"]["w"] == 2
    assert doc["rendered"]["psnr"] is None and doc["rendered"]["ssim"] == 1
    assert doc["summary"]["transitions"] == 3
    assert run("--scale", "3", ok=False, fresh=False) == doc
    pixel = ["--scale", "3", "--region", "9", "8", "1", "1"]
    doc = run(*pixel, "--max-mae", "40", "--max-block", "40", "--max-temporal", "40")
    assert doc["summary"]["mae"] == 17.5 and doc["summary"]["changed"] == .5
    assert [r["temporal"] for r in doc["rows"]] == [None, 40, 10, 30]
    assert math.isclose(doc["rows"][1]["ssim"], .0001/((.2126*120/255)**2+.0001))
    assert run(*pixel, "--check", "rendered", "--min-ssim", "1")["check"]["pairs"] == 2
    for flag, limit, reason in (("--max-mae", "39", "maxMae"), ("--max-block", "39", "maxBlock"),
                                ("--max-temporal", "39", "maxTemporal"), ("--min-ssim", ".99", "minSsim")):
        result = run(*pixel, flag, limit, "--check", "generated", ok=False)
        assert result["check"]["failures"][0]["reason"] == reason
    assert run(ok=False)["check"]["failures"] == [dict(reason="missing-reference", count=2)]
    assert run("--check", "generated", "--allow-skips", ok=False)["check"]["failures"][0]["reason"] == "no-pairs"
    assert run("--scale", "2", "--allow-skips")["summary"]["transitions"] == 0
    assert run("--region", "0", "0", "9", "8", "--allow-skips")["summary"]["ssim"] == 1
    for args in (("--region", "0", "0", "11", "1"), ("--max-block", "nan"), ("--scale", "7")):
        run(*args, ok=False, published=False)
    archive(take, [0, 120, 90, 0], 2, change=lambda d, e: d.update(samplingHz=30))
    archive(ref, [0, 0, 0, 0], change=lambda d, e: d.update(samplingHz=90))
    assert run()["scale"] == 3
    assert run("--scale", "1", ok=False)["check"]["skipped"] == 2
    archive(take, [0, 120, 90, 0], 2, change=lambda d, e: d.update(samplingHz=31))
    run(ok=False, published=False)
    archive(take, [0, 0, 0, 0], stride=3)
    assert run("--max-temporal", "100", ok=False)["check"]["failures"] == [dict(reason="no-transitions")]
    archive(take, [0, 0], size=(9, 8))
    run(ok=False, published=False)
    for change in (lambda d, e: d.update(version=True), lambda d, e: d.update(generated=9),
                   lambda d, e: d["items"][1].update(slot=0), lambda d, e: d["items"].reverse(),
                   lambda d, e: d["items"][0].update(index=False), lambda d, e: e.pop(d["items"][1]["file"]),
                   lambda d, e: e.update({"other.txt": b"extra"}), lambda d, e: e.update({next(iter(e)): b"short"})):
        archive(take, [0, 0, 0, 0], 2, change=change)
        run(ok=False, published=False)


with TemporaryDirectory(prefix="tenon-frame-score-") as folder:
    inspect(Path(folder))
print("Score ZIP, exact alignment, cropped blocks, temporal gates, invalid inputs and no overwrite OK")
