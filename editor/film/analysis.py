"""Read canonical, engine-validated scanlines. All error metrics use linear RGB."""
from array import array
from base64 import b64encode
from contextlib import ExitStack
import math
import struct
import zlib

# Tenon film v1 channel order, shared with native/render/exr.h.
PLANES = ("B", "G", "R", "Z", "albedo.B", "albedo.G", "albedo.R", "id", "motion.X", "motion.Y",
          "normal.X", "normal.Y", "normal.Z", "previousZ", "roughness", "specularDistance", "variance")
BAND = 16
RAMP = [(11, 17, 28), (39, 76, 118), (73, 157, 175), (236, 190, 103), (240, 100, 63)]


def ramp(i):
    p = i * (len(RAMP)-1) / 255
    k = min(len(RAMP)-2, int(p))
    return bytes(round(a + (b-a)*(p-k)) for a, b in zip(RAMP[k], RAMP[k+1]))


PALETTE = [ramp(i) for i in range(256)]


def chunk(key, payload):
    return struct.pack(">I", len(payload)) + key + payload + struct.pack(">I", zlib.crc32(key+payload))


def heatmap(w, h, data):
    header = struct.pack(">IIBBBBB", w, h, 8, 3, 0, 0, 0)
    palette = chunk(b"PLTE", b"".join(PALETTE))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + palette +
            chunk(b"IDAT", zlib.compress(data, 5)) + chunk(b"IEND", b""))


def source(stack, path, w, h):
    # Only called after tenon film --info has checked the entire file. Each
    # scanline contains the 8-byte row descriptor, then the 17 planar channels.
    stream = stack.enter_context(path.open("rb"))
    size = w*4*len(PLANES)
    stream.seek(-(size+8)*h, 2)

    def scanline(y):
        if stream.read(8) != struct.pack("<II", y, size):
            raise ValueError(f"changed OpenEXR scanline in {path.name}")
        fields = array("f")
        fields.fromfile(stream, size//4)
        return fields
    return scanline


def filtered(stack, path, w, h):
    stream = stack.enter_context(path.open("rb"))
    if (stream.readline() != b"PF\n" or stream.readline().split() != [str(w).encode(), str(h).encode()]
            or stream.readline() != b"-1.0\n"):
        raise ValueError("unexpected linear PFM")

    def scanline(y):
        stream.seek(-(y+1)*12*w, 2)
        row = array("f")
        row.fromfile(stream, 3*w)
        return row
    return scanline


def analyze(path, target, denoised, w, h, count, pixels):
    original = result = misses = 0
    noise = bytearray()
    bands = []
    block = bytearray()
    histogram = [0]*256
    with ExitStack() as stack:
        raw = source(stack, path, w, h)
        if target:
            ref, smooth = source(stack, target, w, h), filtered(stack, denoised, w, h)
        for y in range(h):
            data = raw(y)
            if pixels:
                block.extend(data.tobytes())
                if y % BAND == BAND-1 or y == h-1:
                    bands.append(b64encode(zlib.compress(block, 4)).decode("ascii"))
                    block.clear()
            if target:
                guide, sample = ref(y), smooth(y)
            noise.append(0)
            for x in range(w):
                light = 0.2126*data[2*w+x] + 0.7152*data[w+x] + 0.0722*data[x]
                relative = math.sqrt(data[16*w+x]) / (0.012+light)
                value = round(min(1.0, relative)*255)
                noise.append(value)
                histogram[value] += 1
                if target:
                    if (data[7*w+x] != guide[7*w+x] or
                            not math.isclose(data[3*w+x], guide[3*w+x], rel_tol=1e-4, abs_tol=1e-5)):
                        misses += 1
                    for i in range(3):
                        k = i*w+x
                        original += abs(data[k]-guide[k])
                        result += abs(sample[3*x+2-i]-guide[k])
    stats = {"bins": histogram if count > 1 else None}
    if target:
        stats.update({"raw": original/(3*w*h), "filtered": result/(3*w*h), "mismatch": misses})
    return {"stats": stats, "pixels": bands}, heatmap(w, h, noise) if count > 1 else None
