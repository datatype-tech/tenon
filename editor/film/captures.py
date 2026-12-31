"""Inspect final RGBA8 captures and make the same measurements available to CI."""
from base64 import b64encode
import ctypes as ct
from pathlib import Path
import struct
import zlib

from analysis import BAND, heatmap

MAX_BYTES = 256*1024*1024


def image(path, expected=None, rgb=False):
    if not path.is_file() or path.stat().st_size > MAX_BYTES:
        raise ValueError("expected a PNG up to 256 MiB")
    data = path.read_bytes()
    head = b"\x89PNG\r\n\x1a\n"
    if not data.startswith(head) or len(data) < 33 or len(data) > MAX_BYTES:
        raise ValueError("expected PNG signature")
    w, h, depth, kind, compression, filt, interlace = struct.unpack_from(">IIBBBBB", data, 16)
    if not (1 <= w <= 8192 and 1 <= h <= 8192 and w*h <= 16777216):
        raise ValueError("PNG exceeds 8192 per axis or 16777216 pixels")
    if expected and (w, h) != expected:
        raise ValueError(f"expected {expected[0]}x{expected[1]} PNG")
    if depth != 8 or kind not in (2, 6) or (rgb and kind != 2) or compression or filt or interlace:
        raise ValueError("expected non-interlaced RGB8 or RGBA8 capture")
    # Discard ancillary chunks, including private labels and source paths.
    # Animated images and colour-key transparency cannot be represented here.
    out = bytearray(head)
    start, remaining = 8, h*((3 if kind == 2 else 4)*w+1)
    decoder = zlib.decompressobj()
    while start+12 <= len(data):
        n, key = struct.unpack_from(">I4s", data, start)
        end = start+12+n
        if end > len(data) or zlib.crc32(data[start+4:end-4]) != struct.unpack_from(">I", data, end-4)[0]:
            raise ValueError("invalid PNG chunk")
        if start == 8:
            if key != b"IHDR" or n != 13:
                raise ValueError("expected PNG header")
        elif key == b"IDAT":
            remaining -= len(decoder.decompress(data[start+8:end-4], remaining+1))
            if remaining < 0 or decoder.unused_data:
                raise ValueError("invalid PNG data length")
        elif key == b"IEND" and not n and decoder.eof and not remaining and end == len(data):
            out.extend(data[start:end])
            return (w, h), bytes(out)
        elif not key[0] & 32 or key in (b"acTL", b"tRNS"):
            raise ValueError("unexpected PNG chunk")
        if key in (b"IHDR", b"IDAT"):
            out.extend(data[start:end])
        start = end
    raise ValueError("incomplete PNG")


def previous(path, w, h):
    return image(path, (w, h), rgb=True)[1]


def encode(data):
    return b64encode(data).decode("ascii")


def compare(args, item):
    path = item["file"]
    reference = item.get("reference")
    if not reference or "previous" in item:
        raise ValueError("PNG review requires --reference BASE.png after each input")
    label = item.get("label", path.stem).strip()
    if not label or len(label) > 160:
        raise ValueError("use a label of 1..160 characters")
    sources = item.get("sources")
    expected = None
    if sources:
        hd = sources[0]["channel"] not in ("cpu", "gpu") or sources[0].get("profile") == "full-hd"
        expected = (1920, 1080) if hd else (320, 180)
    (w, h), baseline = image(reference, expected)
    _, current = image(path, (w, h))
    lib = ct.CDLL(str(Path(args.engine).resolve().parent.parent / "lib/libtenon_native.so"))
    checker = lib.tenon_compare_png
    checker.argtypes = [ct.c_char_p, ct.c_int32, ct.c_char_p, ct.c_int32, ct.c_int32, ct.c_int32,
                        ct.c_int32, ct.POINTER(ct.c_uint32), ct.c_void_p, ct.c_void_p]
    checker.restype = ct.c_int32
    stats = (ct.c_uint32*261)()
    deltas = ct.create_string_buffer((w+1)*h)
    values = ct.create_string_buffer(w*h*8) if args.pixels else None
    threshold = args.tolerance or 0
    if checker(baseline, len(baseline), current, len(current), w, h, threshold, stats, deltas, values) != 1:
        raise ValueError("cannot decode captures")
    counts = stats[:256]
    peak = max(i for i, n in enumerate(counts) if n)
    changed = sum(counts[threshold+1:])
    data = dict(width=w, height=h, tolerance=threshold, limit=args.max_changed, changed=changed,
                equal=counts[0], maximum=peak, peak=[stats[260] % w, stats[260] // w] if peak else None,
                mean=sum(i*n for i, n in enumerate(counts))/(w*h), box=stats[256:260] if changed else None,
                passed=None if args.max_changed is None else changed <= args.max_changed)
    if sources:
        data["sources"] = sources
    bands = []
    if values is not None:
        view = memoryview(values).cast("B")
        step = BAND*w*8
        bands = [encode(zlib.compress(view[i:i+step], 5)) for i in range(0, len(view), step)]
    images = dict(raw=encode(baseline), filtered=encode(current), noise=encode(heatmap(w, h, deltas.raw)))
    return dict(label=label, images=images, info=data, capture=True, stats=dict(bins=counts), pixels=bands)
