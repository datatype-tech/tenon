"""Exercise secondary Live trace handling with synthetic player logs restricted to a temporary directory."""
from hashlib import sha256
from io import BytesIO
import json
from types import SimpleNamespace
import struct
from unittest.mock import patch
import zlib
from zipfile import ZipFile

from frame_archive import capture_fields, export, filename, verified
from frame_contract import PROFILES, describe
from live_samples import sample, trace_name
from rules import validate


def picture():
    def chunk(key, data):
        return struct.pack(">I", len(data)) + key + data + struct.pack(">I", zlib.crc32(key + data))
    pixels = (b"\x00" + bytes([15, 24, 31, 255]) * 1920) * 1080
    head = struct.pack(">IIBBBBB", 1920, 1080, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(pixels, 1)) + chunk(b"IEND", b"")


def check(root, name, key, primary, matrix, data, log, record, rejects):
    if key not in PROFILES:
        return
    image = picture()
    expected = describe(name, capture_fields(key, primary))
    stream = BytesIO()
    records = []
    with ZipFile(stream, "w") as archive:
        for item in expected["items"]:
            archive.writestr(item["file"], image)
            if "slot" in item:
                records.append(f"Tenon NGX: archived serial={item['index']+1} slot={item['slot']}")
        archive.writestr("review.json", json.dumps(expected, sort_keys=True, separators=(",", ":")))

    def reply(cmd, work, env):
        assert work == root and cmd[cmd.index("--frames-zip")+1] == filename(name)
        (root / trace_name(name)).write_bytes(data)
        (root / (name + "-frames.png")).write_bytes(image)
        (root / filename(name)).write_bytes(stream.getvalue())
        return 0, "\n".join(["Tenon | Vulkan compute RT | NVIDIA RTX fixture",
                             "Tenon | Vulkan adapter | type=2 vendor=0x10de device=0x0", log, *records])

    with patch("live_samples.run", reply):
        details, message = sample(name, [], root, {}, primary)
        rejects(sample, name, [], root, {}, dict(primary, deviceType=1))
    assert not message and details["traceSha256"] == sha256(data).hexdigest()
    assert verified(root, name, details) == stream.getvalue()
    metrics = dict(primary, frameEvidence=details, sha256=sha256(image).hexdigest())
    candidate = validate(record(name, metrics))
    matrix.append([name, metrics, True])
    for change in (dict(digests=[]), dict(stride=-1), dict(traceSha256=""), dict(sha256=None)):
        bad = dict(metrics, frameEvidence=dict(details, **change))
        rejects(validate, record(name, bad))
        matrix.append([name, bad, False])
    if key == "dlss-fg3":
        args = SimpleNamespace(folder=root, channel=name, output=root/"review.zip")
        (root/"record.json").write_text(json.dumps(candidate))
        (root/(name+".png")).write_bytes(image)
        (root/(name+".json")).write_bytes(data)
        with patch("builtins.print"):
            assert export(args) == 0
        assert args.output.read_bytes() == stream.getvalue()
        (root/(name+".json")).write_bytes(b"stale")
        args.output = root/"stale.zip"
        rejects(export, args)
        assert not args.output.exists()
    (root / trace_name(name)).write_bytes(b"other")
    rejects(verified, root, name, details)
    altered = dict(details, traceSha256=sha256(b"other").hexdigest())
    rejects(verified, root, name, altered)
