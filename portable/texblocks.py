"""Keep small TVT mips in the game and split finer levels into 64 KiB blocks."""
from hashlib import sha256
import struct
import zlib

HEADER = struct.Struct("<4s7I")
ENTRY = struct.Struct("<3I")
BLOCK = 65536


def ranges(width, height, count, tiled):
    for level in range(count):
        if not tiled or max(width, height) <= 64:
            yield level, width*height
        else:
            for y in range(0, height, 64):
                for x in range(0, width, 64):
                    yield level, min(width-x, 64)*min(height-y, 64)
        width, height = (width+1)//2, (height+1)//2


def encode(work, src, dest):
    header = src.read(HEADER.size)
    if len(header) != HEADER.size:
        raise ValueError("Truncated TVT header")
    magic, w, h, srgb, count, root, size, checksum = HEADER.unpack(header)
    edge = max(w, h)
    if (magic not in (b"TVT1", b"TVT2") or not 1 <= min(w, h) <= edge <= 8192 or srgb > 1
            or count != (edge-1).bit_length()+1 or root != max(count-7, 0)):
        raise ValueError("Invalid TVT header")
    layout = list(ranges(w, h, count, magic == b"TVT2"))
    entries = src.read(len(layout) * ENTRY.size)
    if len(entries) != len(layout) * ENTRY.size or zlib.adler32(header[4:-4]+entries) != checksum:
        raise ValueError("Invalid TVT directory")
    pages = work / "pages"
    keys = bytearray()
    dest.write(b"TTS" + header[3:] + entries)
    texels = 0
    for (level, cells), (start, length, check) in zip(layout, ENTRY.iter_unpack(entries)):
        texels += cells
        raw = 4*cells
        if texels > 33554432 or src.tell() != start or not 6 <= length <= raw + raw//512 + 64:
            raise ValueError(f"Invalid TVT mip {level}")
        blob = src.read(length)
        if len(blob) != length or zlib.adler32(blob) != check:
            raise ValueError(f"Damaged TVT mip {level}")
        if level >= root:
            dest.write(blob)
        else:
            pages.mkdir(exist_ok=True)
            for at in range(0, length, BLOCK):
                block = blob[at:at+BLOCK]
                key = sha256(block).digest()
                (pages / (key.hex()+".tpg")).write_bytes(block)
                keys.extend(key)
    if src.tell() != size or src.read(1):
        raise ValueError("Incorrect TVT length")
    dest.write(keys)
