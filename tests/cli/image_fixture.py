"""Generate small deterministic RGB or RGBA fixtures for rendering tests."""
from struct import pack
import zlib


def png(w, h, pixels, channels):
    def chunk(code, data):
        return pack(">I", len(data))+code+data+pack(">I", zlib.crc32(code+data))
    header = pack(">IIBBBBB", w, h, 8, 6 if channels == 4 else 2, 0, 0, 0)
    rows = b"".join(b"\0"+bytes(pixels[i:i+w*channels]) for i in range(0, len(pixels), w*channels))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR", header)+chunk(b"IDAT", zlib.compress(rows))+chunk(b"IEND", b"")
