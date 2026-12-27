"""A white wall can only see the emitter through diffuse transport."""
import struct
import subprocess
from statistics import mean
from common import EXE, check, run, pfm


ROOM = """level Room {
    entity Lens {type=camera; pos=0,0,1; target=0,0,0; fov=45;}
    entity Sky {type=sky; zenith=0,0,0; horizon=0,0,0; ground=0,0,0; irradiance="room.tgi";}
    entity Wall {type=box; pos=0,0,0; size=6,6,0.04; color=1,1,1;}
    entity Lamp {type=box; pos=0,0,1.8; size=6,6,0.1; color=0,0,0; emission=2,0,0;}
}
"""
GRID = ["--min", "-1.5,-1.5,-0.5", "--max", "1.5,1.5,1.5", "--grid", "7,7,6", "--rays", "128"]


def bake(src, out, flags=GRID, ok=True):
    p = subprocess.run([EXE, "bake", src, *flags, "-o", out], capture_output=True, timeout=45, text=True)
    assert p.returncode == (0 if ok else 2), (p.stdout, p.stderr)
    if ok:
        assert "294 probes" in p.stdout
        return out.read_bytes()


def frame(level, backend="cpu", bounces=0, live=False):
    file = level.with_suffix(".pfm")
    flags = ["--quality", "live"] if live else ["--bounces", bounces, "--spp", 2 if bounces else 1]
    run("--scene", level, "--width", 48, "--height", 26, "--no-denoise", *flags, "-o", file,
        backend=backend, allow_skip=backend != "cpu")
    return pfm(file, 48, 26, 3)


def case(backend):
    def test(root):
        folder = root / "照明 测试"
        folder.mkdir()
        src = folder / "Room.tnm"
        target = folder / "room.tgi"
        src.write_text(ROOM)
        # A missing or outdated baked asset must never contribute to a new bake.
        data = bake(src, target)
        assert len(data) == 48 + 294*32
        assert struct.unpack("<4s5I", data[:24]) == (b"TGI\0", 1, 7, 7, 6, 128)
        rgb = frame(src, backend)
        assert 1.1 < mean(rgb[::3]) < 2.2 and max(rgb[1::3]) == max(rgb[2::3]) == 0
        if backend != "cpu":
            ref = frame(src)
            assert mean(abs(x-y) for x, y in zip(rgb, ref)) < 2e-5
            return
        assert min(frame(src, live=True)[::3]) > 1.1
        src.write_text(ROOM.replace("type=sky;", "type=sky; indirect=0.25;"))
        quarter = frame(src)
        assert max(abs(x*.25-y) for x, y in zip(rgb, quarter)) < 1e-6
        src.write_text(ROOM)
        full = frame(src, bounces=2)
        src.write_text(ROOM.replace('irradiance="room.tgi";', ''))
        assert full == frame(src, bounces=2)
        assert max(frame(src)) == 0

        # The bake excludes a moving emitter marked bake=false, and respects
        # a static occluder between the subject and an off-camera light.
        wall = "entity Stop { type=box; pos=0,0,1.35; size=12,12,0.22; color=0,0,0; }"
        for name, text in [("off", ROOM.replace("entity Lamp {", "entity Lamp {bake=false;")),
                           ("block", ROOM[:-2] + wall + "\n}\n")]:
            src.write_text(text.replace("room.tgi", name+".tgi"))
            bake(src, folder / (name+".tgi"))
            assert max(frame(src)) < 0.001
        src.write_text(ROOM)
        assert bake(src, root / "again.tgi") == data
        bake(src, target, ok=False)
        assert target.read_bytes() == data
        for flags in [[], GRID + ["--max", "2,2,2"], GRID[:-1]+["1"],
                      GRID[:4]+["--grid", "96,96,96"], ["--max", "1,1,1"],
                      ["--min", "0,0,0", "--max", "1,1,0"]]:
            invalid = root / "invalid.tgi"
            bake(src, invalid, flags, False)
            assert not invalid.exists()
        for broken in [data[:30], data[:-1], b"?" + data[1:], data+b"!",
                       data[:24] + struct.pack("<f", float("nan")) + data[28:],
                       data[:51]+b"\xff"+data[52:]]:
            target.write_bytes(broken)
            log = run("--scene", src, "--quality", "live", "--width", 16, "--height", 16,
                      "-o", root / "invalid.png", expect=2)
            assert "irradiance" in log and not (root / "invalid.png").exists()
        assert bake(src, root / "rebuilt.tgi") == data
    return test


check({"bake": case("cpu"), "bake_vk": case("vulkan"), "bake_compute": case("compute")})
