"""Load Tenon review ZIPs without extracting files or executing any project code."""
from hashlib import sha256
from io import BytesIO
import json
import math
import re
import struct
from zipfile import BadZipFile, ZipFile, ZIP_STORED

from frame_contract import ARCHIVE_LIMIT
from probes import png_digest

PIXELS = 8 * 1024**2
IMAGE = re.compile(r"frame_[0-9]{6}(?:\.g[1-5])?\.png")


def check(condition):
    if not condition:
        raise ValueError("Incomplete or invalid Tenon frame archive")


def unique(pairs):
    data = dict(pairs)
    check(len(data) == len(pairs))
    return data


def integer(value, lo, hi):
    check(type(value) is int and lo <= value <= hi)
    return value


def reference_grid(doc, items, draws):
    """A sparse reference keeps original time indices, including both endpoints."""
    from frame_contract import PROFILES
    grid = doc.get("grid")
    check(isinstance(grid, dict) and set(grid) == {"channel", "scale", "source", "spp"})
    factor = integer(grid["scale"], 2, 6)
    integer(grid["spp"], 1, 16)
    check(isinstance(grid["source"], str) and re.fullmatch("[0-9a-f]{64}", grid["source"]))
    if grid["channel"] == "game":
        check(grid["spp"] == 1 and factor == doc.get("demoStep") and draws == 15*factor+1)
        check(integer(doc.get("samplingHz"), 60, 60) == 60)
    else:
        check("demoStep" not in doc and grid["channel"] in PROFILES and doc["orbit"] == (grid["channel"] != "dlss-hud"))
        check(doc.get("samplingHz") == 30*factor and (draws-1) % factor == 0)
    check(doc["backend"] != "dlss" and doc["generated"] == 0 and doc["images"] == "rendered" and doc["stride"] == 1)
    indices = [integer(row.get("index"), 0, draws-1) for row in items]
    check(indices == sorted(set(indices)) and indices[0] == 0 and indices[-1] == draws-1)
    check(all(row.get("input") == f'{doc["width"]}x{doc["height"]}' for row in items))
    return indices


def timeline(doc):
    """Follow the same sampling plan as the editor, including a short final stride."""
    check(isinstance(doc, dict) and type(doc.get("orbit")) is bool)
    grid = integer(doc.get("version"), 1, 2) == 2
    check(grid == ("grid" in doc))
    check(doc.get("backend") in ("cpu", "compute", "vulkan", "dlss"))
    if "demoStep" in doc:
        step = integer(doc["demoStep"], 4, 6)
        check(not doc["orbit"] and (grid or doc.get("rendered") == 16 and integer(doc.get("samplingHz"), 10, 15)*step == 60))
    elif "samplingHz" in doc:
        check(integer(doc["samplingHz"], 30, 180) % 30 == 0)
    w = integer(doc.get("width"), 1, 1920)
    h = integer(doc.get("height"), 1, 1080)
    draws = integer(doc.get("rendered"), 2, 120)
    count = integer(doc.get("generated"), 0, (draws - 1) * 5)
    stride = integer(doc.get("stride"), 1, draws - 1)
    check(doc.get("images") in ("rendered", "rendered-and-generated"))
    extra = doc["images"] == "rendered-and-generated"
    limit = 2 if extra or grid else 1
    items = doc.get("items")
    check(isinstance(items, list) and 2 <= len(items) <= 16 * limit and w*h*len(items) <= PIXELS*limit)
    check(all(isinstance(row, dict) for row in items))
    draws_at = reference_grid(doc, items, draws) if grid else [*range(0, draws-1, stride), draws-1]
    max_draws = 32 if grid and doc["grid"]["channel"] == "game" else 16
    check(len(draws_at) <= max_draws and w*h*len(draws_at) <= PIXELS*(2 if grid else 1))
    cursor = 0
    for i in draws_at:
        check(cursor < len(items))
        first = items[cursor]
        slots = integer(first.get("slots"), 1, 5) if first.get("source") == "generated" else 0
        check((not slots or extra and i > 0) and cursor + slots < len(items))
        for slot in [*range(1, slots+1), 0]:
            row = items[cursor]
            integer(row.get("index"), i, i)
            suffix = f".g{slot}" if slot else ""
            check(row.get("file") == f"frame_{i:06}{suffix}.png" and "ms" in row and "input" in row)
            if slot:
                integer(row.get("slot"), slot, slot)
                integer(row.get("slots"), slots, slots)
                check(row.get("source") == "generated" and row["input"] is None and row["ms"] is None)
            else:
                ms, size = row["ms"], row["input"]
                check(row.get("source") == "rendered" and "slot" not in row and "slots" not in row)
                check(ms is None or type(ms) in (int, float) and 0 <= ms <= 240000 and math.isfinite(ms))
                check(isinstance(size, str) and re.fullmatch(r"[1-9][0-9]{0,3}x[1-9][0-9]{0,3}", size))
                check(max(map(int, size.split("x"))) <= 8192)
            cursor += 1
    inserted = cursor - len(draws_at)
    check(cursor == len(items) and inserted <= count)
    check(not extra or count-inserted <= (draws-len(draws_at))*5)
    return w, h


def entries(blob):
    """Require contiguous, uncompressed records with consistent local and directory sizes."""
    check(len(blob) >= 22 and blob[-22:-18] == b"PK\x05\x06")
    disk, central, here, total, size, offset, comment = struct.unpack_from("<HHHHIIH", blob, len(blob)-18)
    check(not (disk or central or comment) and 3 <= total <= 33 and here == total and offset+size == len(blob)-22)
    files = {}
    with ZipFile(BytesIO(blob)) as z:
        check(len(z.infolist()) == total and z.start_dir == offset)
        cursor = 0
        for row in z.infolist():
            name = row.filename
            check(row.header_offset == cursor and cursor+30 <= offset and name not in files)
            check(row.orig_filename == name and (name == "review.json" or IMAGE.fullmatch(name)))
            check(row.compress_type == ZIP_STORED and row.file_size == row.compress_size > 0)
            check(name != "review.json" or row.file_size <= 32768)
            flags, method, crc, packed, raw, n, extra = struct.unpack_from("<HH4xIIIHH", blob, cursor+6)
            check(flags == row.flag_bits and not flags & ~2048 and method == ZIP_STORED)
            check(crc == row.CRC and packed == raw == row.file_size)
            check(blob[cursor+30:cursor+30+n] == name.encode("ascii"))
            cursor += 30+n+extra+packed
            check(cursor <= offset)
            files[name] = z.read(row)
        check(cursor == offset and "review.json" in files)
    return files


def read(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > ARCHIVE_LIMIT:
        raise ValueError("Expected a regular frame ZIP up to 64 MiB")
    with path.open("rb") as stream:
        data = stream.read(ARCHIVE_LIMIT+1)
    check(len(data) <= ARCHIVE_LIMIT)
    try:
        files = entries(data)
        doc = json.loads(files.pop("review.json").decode("utf-8-sig"), object_pairs_hook=unique)
        size = timeline(doc)
        check(set(files) == {row["file"] for row in doc["items"]})
        for image in files.values():
            png_digest(image, size, require_signal=False)
    except (BadZipFile, NotImplementedError, RuntimeError, struct.error) as exc:
        raise ValueError("Invalid frame ZIP") from exc
    return doc, files, sha256(data).hexdigest()
