"""Bake TVT1 mip levels or independently streamable TVT2 tiles using the engine's RGBA8 mip filter."""
import argparse
import ctypes as ct
import os
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import zlib


HEADER = struct.Struct("<4s7I")
ENTRY = struct.Struct("<3I")


def pieces(w, h, tiled):
    count = 0
    while True:
        count += ((w+63)//64)*((h+63)//64) if tiled else 1
        if w == h == 1:
            return count
        w, h = (w+1)//2, (h+1)//2


def blocks(base, w, h, tiled):
    view = memoryview((ct.c_ubyte * (4*w*h)).from_address(base)).cast("B")
    if not tiled or max(w, h) <= 64:
        yield zlib.compress(view, level=5)
        return
    for y in range(0, h, 64):
        for x in range(0, w, 64):
            end = min(w, x+64)
            rows = (view[4*(i*w+x):4*(i*w+end)] for i in range(y, min(h, y+64)))
            yield zlib.compress(b"".join(rows), level=5)


def pyramid(engine, source, srgb, tiled):
    lib = ct.CDLL(str(engine.resolve().parent.parent / "lib/libtenon_native.so"))
    lib.tenon_texture_create.restype = ct.c_int64
    lib.tenon_texture_release.argtypes = [ct.c_int64]
    lib.tenon_texture_release.restype = None
    lib.tenon_texture_load.argtypes = [ct.c_int64, ct.c_int32, ct.c_int32, ct.c_char_p]
    lib.tenon_texture_chain.argtypes = [ct.c_int64, ct.POINTER(ct.c_uint32)]
    lib.tenon_texture_chain.restype = ct.c_void_p
    atlas = lib.tenon_texture_create()
    try:
        if atlas <= 0 or lib.tenon_texture_load(atlas, 0, 0 if srgb else 1, os.fsencode(source)) != 1:
            raise ValueError("cannot read source pixels")
        size = (ct.c_uint32 * 2)()
        base = lib.tenon_texture_chain(atlas, size)
        if not base or max(size) > 8192:
            raise ValueError("texture cannot exceed 8192 pixels on either axis")
        w, h = size
        level = 0
        while True:
            for block in blocks(base, w, h, tiled):
                yield level, w, h, block
            level += 1
            if w == h == 1:
                break
            base += w*h*4
            w, h = (w+1)//2, (h+1)//2
    finally:
        lib.tenon_texture_release(atlas)


def bake(engine, source, srgb, output, tiled=False):
    magic = b"TVT2" if tiled else b"TVT1"
    if (source.suffix.lower() not in (".png", ".jpg", ".jpeg") or not source.is_file()
            or source.stat().st_size > 256 * 1024**2):
        raise ValueError("expected PNG or JPEG input up to 256 MiB")
    if output.suffix != ".tvt" or output.is_symlink() or output.exists():
        raise ValueError("choose a new .tvt output file")
    with TemporaryDirectory(dir=output.parent) as tmp:
        file = Path(tmp) / "chain"
        entries = bytearray()
        root = None
        with file.open("wb") as out:
            for level, w, h, block in pyramid(engine, source, srgb, tiled):
                if not entries:
                    width, height = w, h
                    count = (max(w, h)-1).bit_length()+1
                    out.seek(HEADER.size + pieces(w, h, tiled) * ENTRY.size)
                if root is None and max(w, h) <= 64:
                    root = level
                entries += ENTRY.pack(out.tell(), len(block), zlib.adler32(block))
                out.write(block)
            length = out.tell()
            fields = (width, height, int(srgb), count, root, length)
            checksum = zlib.adler32(struct.pack("<6I", *fields) + entries)
            out.seek(0)
            out.write(HEADER.pack(magic, *fields, checksum))
            out.write(entries)
        os.link(file, output)
    print(f"Tenon | {magic.decode()} {width}x{height} | {count} mips | root {root} | {length} bytes")


def main():
    parser = argparse.ArgumentParser(prog="tenon mipmap", description=__doc__)
    parser.add_argument("engine", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("source", type=Path)
    parser.add_argument("--space", choices=("srgb", "linear"), default="srgb")
    parser.add_argument("--tiles", action="store_true", help="stream 64x64 fine tiles independently")
    parser.add_argument("-o", "--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        bake(args.engine, args.source, args.space == "srgb", args.output, args.tiles)
    except (OSError, ValueError, zlib.error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
