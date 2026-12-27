"""Run the actual Bid executable without a window system."""
from array import array
from pathlib import Path
import math
import os
import struct
import subprocess
import sys
import tempfile
import zlib

EXE = Path(sys.argv[1]).resolve()
ROOT = Path(__file__).resolve().parents[2]
AOVS = ("depth", "motion", "normal", "albedo", "roughness", "specular_distance", "id")


def run(*args, expect=0, backend="cpu", directory=None, env=None, allow_skip=False, window=False):
    settings = os.environ.copy()
    for key in ("DISPLAY", "WAYLAND_DISPLAY"):
        settings.pop(key, None)
    settings["SDL_VIDEODRIVER"] = "dummy" if window else "invalid"
    if backend == "cpu":
        settings["VK_DRIVER_FILES"] = "/nonexistent-tenon-icd"
    if env:
        settings.update(env)
    command = [EXE, "render", "--window" if window else "--headless", "--backend", backend, *map(str, args)]
    proc = subprocess.run(command, text=True, cwd=directory, env=settings,
                          capture_output=True, timeout=120)
    log = proc.stdout + proc.stderr
    assert "VUID-" not in log and "Validation Error" not in log, log
    if proc.returncode == 77 and allow_skip:
        print("Skipping Vulkan ray tracing on this device", log)
        sys.exit(77)
    assert proc.returncode == expect, (command, proc.returncode, log)
    return log


def pfm(path, width, height, channels):
    with open(path, "rb") as f:
        assert f.readline() == (b"PF\n" if channels == 3 else b"Pf\n")
        assert f.readline().split() == [str(width).encode(), str(height).encode()]
        assert float(f.readline()) == -1.0
        data = array("f", f.read())
    assert len(data) == width * height * channels
    assert all(map(math.isfinite, data))
    return data


def png(path, width, height):
    """Verify chunks, dimensions, RGB layout, checksums and decompressed length."""
    with open(path, "rb") as f:
        assert f.read(8) == b"\x89PNG\r\n\x1a\n"
        stream = bytearray()
        header = False
        while True:
            length, kind = struct.unpack(">I4s", f.read(8))
            chunk = f.read(length)
            assert zlib.crc32(kind + chunk) == struct.unpack(">I", f.read(4))[0]
            if kind == b"IHDR":
                header = True
                assert struct.unpack(">IIBBBBB", chunk) == (width, height, 8, 2, 0, 0, 0)
            elif kind == b"IDAT":
                stream.extend(chunk)
            elif kind == b"IEND":
                break
        assert header and not f.read()
        assert len(zlib.decompress(stream)) == height * (1 + 3 * width)


def capture(path, width=96, height=54, *extra, backend="cpu"):
    path.mkdir()
    run("--width", width, "--height", height, "--spp", 3, "--output", path / "color.pfm",
        "--aov-dir", path / "aovs", *extra, backend=backend, allow_skip=backend in ("vulkan", "compute"))
    images = {"color": pfm(path / "color.pfm", width, height, 3)}
    for key in AOVS:
        n = 3 if key in ("normal", "motion", "albedo") else 1
        images[key] = pfm(path / "aovs" / (key + ".pfm"), width, height, n)
    return images


def check(cases):
    with tempfile.TemporaryDirectory(prefix="tenon-") as folder:
        cases[sys.argv[2]](Path(folder))
