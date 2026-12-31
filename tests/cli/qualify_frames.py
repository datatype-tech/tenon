"""Exercise the optional NGX archive path with in-memory test fixtures and a real missing-device probe."""
from hashlib import sha256
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile
import zlib

EXE = Path(sys.argv[1]).resolve()
HERE = Path(__file__).resolve().parents[2] / "editor/qualification"
sys.path.insert(0, str(HERE))
from frame_contract import ADAPTIVE, PROFILES, SIZE, describe, interval, validate_archive
from frame_archive import filename, package, verified
from ngx_checks import probe
from probes import png_digest
from evidence import check_engine_trace
import qualify_pacing
import qualify_reference


def rejects(call, *args):
    try:
        call(*args)
    except (ValueError, zlib.error):
        return
    raise AssertionError(call.__name__ + " accepted invalid test data")


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def image(width, height, raw, extra=b""):
    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    body = chunk(b"IDAT", zlib.compress(raw, 1) + extra)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + body + chunk(b"IEND", b"")


def contracts():
    """All requested archives fit the editor's eight Full HD image budget."""
    for key in PROFILES:
        details = dict(input="1280x720", stride=interval(key))
        if key == ADAPTIVE:
            details.update(factors=[2, 2, 6], maximum=6)
        if key == "dlss-dynamic-fg":
            details.update(inputs=["1280x720"]*6 + ["960x540"]*8, targetFps=1000, minimum="640x360")
        review = describe(key, details)
        qualify_reference.contract(key, details, rejects)
        samples = review["items"]
        assert len(samples) <= 8 and samples[0]["index"] == 0 and samples[-1]["index"] == review["rendered"]-1
        assert not samples[-1].get("slot")
        details.update(sha256="a"*64, digests=["b"*64]*len(samples))
        assert validate_archive(key, details) == review
        for change in (dict(stride=0), dict(stride=True), dict(input="5000x2"), dict(digests=[]),
                       dict(sha256=""), dict(digests=[None]*len(samples))):
            rejects(validate_archive, key, dict(details, **change))
        if key == ADAPTIVE:
            rejects(validate_archive, key, dict(details, factors=[2, 1, 5], digests=["b"*64]*2))
    for bad in (b"\x00"*4, b"\x05abc", b"\x00abcd", b"\x01ab", b"\0" * 100000):
        rejects(png_digest, image(1, 1, bad), (1, 1))
    rejects(png_digest, image(1, 1, b"\x00abc", b"extra"), (1, 1))


def simulate(folder):
    """Use synthetic NGX text only inside the isolated parser fixture. Never issue a hardware record."""
    key = "dlss-fg3"
    data = image(*SIZE, (b"\x00" + b"\x23\x49\xac" * SIZE[0]) * SIZE[1])
    bad = data[:-1] + b"x"
    rows = ["Tenon NGX: DLSS 1280x720 -> 1920x1080 mode=quality", "Tenon Vulkan presentation: 1920x1080, test"]
    for i, count in enumerate([0, 2, 2]):
        rows.append(f"Tenon NGX: evaluated 1280x720 -> 1920x1080 reset={int(not i)}")
        rows.append(f"Tenon NGX: generated={count} reset={int(not i)}")
        rows.extend(["Tenon Vulkan swapchain: presented intermediate"]*count)
        rows.append("Tenon Vulkan swapchain: presented real")
    primary = "\n".join(rows)
    slots = [f"Tenon NGX: archived serial={i} slot={s}" for i in [2, 3] for s in [1, 2]]
    log = "\n".join([primary, *slots])
    frames = folder / (key + "-review") / "frames"
    details = dict(input="1280x720", stride=1, generated=4)
    items = describe(key, details)["items"]

    def respond(cmd, path, env=None):
        if "--dlss-info" in cmd:
            return 0, "NGX startup OK"
        assert env["TENON_NGX_TRACE"] == "1"
        Path(cmd[cmd.index("-o")+1]).write_bytes(data)
        if "--sequence" not in cmd:
            assert "--sequence-generated" not in cmd and not frames.exists()
            trace = Path(cmd[cmd.index("--trace")+1])
            trace.write_text(json.dumps(qualify_pacing.fixture(key, details)))
            return 0, primary
        assert str(cmd[cmd.index("--sequence")+1]) == str(frames)
        assert cmd[cmd.index("--sequence-generated")+1] == "on"
        frames.mkdir()
        for row in items:
            (frames / row["file"]).write_bytes(data)
        return 0, log

    with patch.dict(os.environ, DISPLAY=":test"), patch("ngx_checks.run", respond), patch("frame_archive.run", respond):
        row = probe(key, EXE, [], folder, True)
    assert row["status"] == "pass", row
    output = folder / (key + ".png")
    metrics = row["metrics"]
    check_engine_trace(folder, key, metrics)
    qualify_reference.execute(folder, row)
    assert metrics["pacing"]["queuePairs"] == 6
    altered = dict(metrics, pacing=dict(metrics["pacing"], queueP95Us=5600))
    rejects(check_engine_trace, folder, key, altered)
    (folder / (key + ".json")).write_bytes(b"{}")
    rejects(check_engine_trace, folder, key, metrics)
    capture = metrics["frameEvidence"]
    source = folder / filename(key)
    assert verified(folder, key, capture) == source.read_bytes()
    with ZipFile(source) as archive:
        assert archive.testzip() is None
        assert json.loads(archive.read("review.json"))["items"] == items
    rejects(verified, folder, key, dict(capture, digests=["0"*64]*len(items)))
    rejects(package, key, details, frames, output, primary, folder / "missing.zip")
    swapped = "\n".join([primary, *reversed(slots)])
    rejects(package, key, details, frames, output, swapped, folder / "wrong.zip")
    first = frames / items[1]["file"]
    first.write_bytes(bad)
    rejects(package, key, details, frames, output, log, folder / "corrupt.zip")
    first.unlink()
    rejects(package, key, details, frames, output, log, folder / "short.zip")
    source.write_bytes(source.read_bytes()[:-24])
    rejects(verified, folder, key, capture)
    rejects(verified, folder, key, dict(capture, sha256=sha256(source.read_bytes()).hexdigest()))


def pending(folder):
    """The real CLI must not create a successful archive on a CPU-only host."""
    args = [EXE, "qualify", "run", "--frame-evidence", "-o", folder]
    env = dict(os.environ, VK_DRIVER_FILES="/missing-vulkan-icd")
    for flags, code in [(["--require", "dlss-fg2"], 2), (["--evidence", "--require", "dlss"], 2),
                        (["--evidence", "--dlss-suite"], 77)]:
        task = subprocess.run([*args, *flags], capture_output=True, text=True, env=env, timeout=120)
        assert task.returncode == code, (task.stdout, task.stderr)
    assert sorted(folder.iterdir()) == [folder / "record.json"]
    assert "frame-evidence" in task.stderr
    tests = json.loads((folder / "record.json").read_bytes())["tests"]
    assert {r["id"] for r in tests if r["status"] == "blocked"}.issuperset(PROFILES)
    assert not any("frameEvidence" in r["metrics"] for r in tests)


with TemporaryDirectory(prefix="Tenon frame archive ") as tmp:
    contracts()
    simulate(Path(tmp))
    pending(Path(tmp) / "pending")
