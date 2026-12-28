"""Keep small TVT mips in the game and split finer levels into 64 KiB blocks."""
from hashlib import sha256
import struct
import zlib

HEADER = struct.Struct("<4s7I")
ENTRY = struct.Struct("<3I")
BLOCK = 65536


def encode(work, src, dest):
    header = src.read(HEADER.size)
    if len(header) != HEADER.size:
        raise ValueError("Truncated TVT header")
    magic, w, h, srgb, count, root, size, checksum = HEADER.unpack(header)
    edge = max(w, h)
    if (magic != b"TVT1" or not 1 <= min(w, h) <= edge <= 8192 or srgb > 1
            or count != (edge-1).bit_length()+1 or root != max(count-7, 0)):
        raise ValueError("Invalid TVT header")
    entries = src.read(count * ENTRY.size)
    if len(entries) != count * ENTRY.size or zlib.adler32(header[4:-4]+entries) != checksum:
        raise ValueError("Invalid TVT directory")
    pages = work / "pages"
    keys = bytearray()
    dest.write(b"TTS1" + header[4:] + entries)
    texels = 0
    for level, (start, length, check) in enumerate(ENTRY.iter_unpack(entries)):
        texels += w*h
        if (texels > 33554432 or src.tell() != start or not 6 <= length <= w*h*4 + w*h*4//512 + 64):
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
        w, h = (w+1)//2, (h+1)//2
    if src.tell() != size or src.read(1):
        raise ValueError("Incorrect TVT length")
    dest.write(keys)
