"""Verify desktop ZIP bytes with and without the generated-frame marker module."""
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile
import json
import re
import struct
import sys
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "editor/qualification"))
from probes import png_digest
import display_trace


def marker(png):
    """The transport fixture paints opaque magenta. Do not interpret it as a generated image."""
    parts = []
    i = 8
    while i < len(png):
        size, kind = struct.unpack_from(">I4s", png, i)
        if kind == b"IDAT":
            parts.append(png[i+8:i+8+size])
        i += size + 12
    return zlib.decompress(b"".join(parts))[1:5] == b"\xff\x00\xff\xff"


def slots(dest, text, count, final="final.png"):
    """Both lens changes and the initial reset produce no interpolation slots."""
    if (dest / "log.json").is_file():
        display_trace.sequence(json.loads((dest / "log.json").read_bytes()), [0, count, count, 0, count])
    with ZipFile(dest / "shots.zip") as archive:
        assert archive.testzip() is None
        data = json.loads(archive.read("review.json"))
        assert all(f.compress_type == ZIP_STORED for f in archive.infolist())
        assert data["generated"] == 3 * count and data["rendered"] == 5
        assert data["images"] == "rendered-and-generated" and data["backend"] == "dlss"
        assert data["width"] == 193 and data["height"] == 121 and data["stride"] == 1
        items = iter(data["items"])
        order, expected = [], []
        for index in range(5):
            stem = f"frame_{index:06}"
            if index not in (0, 3):
                for n in range(1, count+1):
                    name = f"{stem}.g{n}.png"
                    row = dict(source="generated", slot=n, slots=count, index=index, ms=None, input=None, file=name)
                    assert next(items) == row
                    pixels = archive.read(name)
                    png_digest(pixels, (193, 121))
                    assert marker(pixels)
                    expected.append((str(index + 1), str(n)))
                    order.append(name)
            name = f"{stem}.png"
            row = next(items)
            assert row == dict(source="rendered", index=index, input="96x60", ms=None, file=name)
            image = archive.read(name)
            png_digest(image, (193, 121))
            assert not marker(image)
            order.append(name)
        assert not list(items) and image == (dest / final).read_bytes()
        assert archive.namelist() == order + ["review.json"]
        assert re.findall(r"Tenon NGX: archived serial=(\d+) slot=(\d+)\b", text) == expected


def cpu(root, game, run):
    """Review cannot change commands, PCM samples or the composited output."""
    directory = root / "capture"
    directory.mkdir()
    basic = [game, "--demo", "--headless", "--renderer", "software", "--dlss", "off",
             "--width", "192", "--height", "108", "--stride", "2", "--ticks", "41"]
    for key in ("base", "sample"):
        extra = ["--frames-zip", "Real frames.zip"] if key == "sample" else []
        run(directory, *basic, "--capture", key+".png", "--record", key+".tnr",
            "--audio-out", key+".wav", "--layout", "stereo", *extra)
    for ext in (".png", ".tnr", ".wav"):
        a, b = [(directory / (key + ext)).read_bytes() for key in ("base", "sample")]
        assert a == b and len(a) > 44
    path = directory / "Real frames.zip"
    with ZipFile(path) as archive:
        review = json.loads(archive.read("review.json"))
        assert review["backend"] == "cpu" and review["generated"] == 0
        assert review["images"] == "rendered" and review["rendered"] == 21 and review["stride"] == 2
        assert [s["index"] for s in review["items"]] == list(range(0, 21, 2))
        assert archive.read("frame_000020.png") == (directory / "sample.png").read_bytes()
        assert archive.testzip() is None
    original = path.read_bytes()
    short = [*basic[:-1], "4", "--frames-zip", path.name]
    run(directory, *short, expect=1)
    assert path.read_bytes() == original
    for flags in (["--frames-zip", "bad.png"], ["--ticks", "1"], ["--ticks", "241"], ["--realtime"]):
        run(directory, *short, *flags, expect=2)
    assert path.read_bytes() == original
