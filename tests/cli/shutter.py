"""Check motion blur in linear radiance and compare continuous and resumed captures."""
import subprocess
from common import AOVS, EXE, check, pfm, run


SOURCE = """level Shutter {
    entity Lens { type=camera; pos=0,0,6; target=0,0,0; fov=40; }
    entity Wall { type=box; pos=0,0,-2; size=15,10,0.2; color=0,0,0; emission=0,0,0.4; }
    entity Rotor { type=group;
        entity Bar { type=box; pos=0,0,1.8; size=0.08,2,0.05; color=0,0,0; emission=2,0,0; }
    }
    entity Guard { type=box; pos=0,-0.48,2.5; size=1.35,0.35,0.05; color=0,0,0; emission=0,1,0; }
}"""


def shutter(root, backend="cpu"):
    scene = root / "Shutter.tnm"
    scene.write_text(SOURCE)
    width, height = 240, 144
    base = ("--scene", scene, "--quality", "live", "--width", width, "--height", height,
            "--no-denoise", "--frames", 2, "--spin", "Rotor", 14)

    def frame(name, angle, *args):
        path = root / (name + ".pfm")
        run(*base, "--shutter", angle, *args, "-o", path, backend=backend, allow_skip=backend != "cpu")
        return pfm(path, width, height, 3)

    span, source = [], None
    for angle in (0, 90, 180, 360):
        image = frame(str(angle), angle)
        if angle == 0:
            source = image
        # A moving red lamp passes behind a fixed green occluder.
        foreground = [i for i in range(0, len(source), 3) if source[i+1] > .9]
        assert len(foreground) > 500
        assert all(image[i:i+3] == source[i:i+3] for i in foreground)
        start = height//2 * width * 3
        red = image[start:start + width*3:3]
        assert 7 < sum(red) < 9 and max(red) > .25
        span.append(sum(v > .03 for v in red))
    assert all(a < b for a, b in zip(span, span[1:])), span
    if backend != "cpu":
        return
    for bad in (-1, 360.1, "nan"):
        run(*base, "--shutter", bad, expect=2)
    for angle in (0, 180):
        frame("info"+str(angle), angle, "--aov-dir", root / str(angle))
    assert (root / "info0.pfm").read_bytes() != (root / "info180.pfm").read_bytes()
    for name in AOVS:
        assert (root / "0" / (name+".pfm")).read_bytes() == (root / "180" / (name+".pfm")).read_bytes()
    for name, options in (("static", ("--scene", scene, "--frames", 2)),
                          ("cut", ("--scene", "prologue", "--time", 1.4, "--fps", 5, "--frames", 2))):
        for angle in (0, 360):
            run(*options, "--width", 128, "--height", 72, "--quality", "live", "--shutter", angle,
                "-o", root / (name + str(angle) + ".pfm"))
        assert (root / (name+"0.pfm")).read_bytes() == (root / (name+"360.pfm")).read_bytes()
    full = frame("original", 180, "--sequence", root / "full")
    part = frame("resumed", 180, "--sequence", root / "part", "--from-frame", 1)
    assert part == full and not (root / "part/frame_000000.pfm").exists()
    assert (root / "part/frame_000001.pfm").read_bytes() == (root / "full/frame_000001.pfm").read_bytes()


def replay(root):
    tape = root / "walk.tnr"
    cli = [EXE, "play", "--game", "meridian", "--headless", "--quality", "live", "--backend", "cpu",
           "--width", "160", "--height", "90", "--no-hud", "--no-audio", "--fps", "12"]
    for name, angle, args in (
            ("all", 180, ["--demo", "--record", tape, "--frames", "6", "--sequence", root/"shots"]),
            ("last", 180, ["--replay", tape, "--frames", "12"]),
            ("crisp", 0, ["--replay", tape, "--frames", "12"])):
        subprocess.run([*cli, *args, "--shutter", str(angle), "-o", root / (name+".png")], check=True,
                       timeout=60, cwd=root, stdout=subprocess.DEVNULL)
    assert (root/"all.png").read_bytes() == (root/"last.png").read_bytes()
    assert (root/"all.png").read_bytes() != (root/"crisp.png").read_bytes()


check({"shutter": shutter, "shutter_game": replay, "shutter_vk": lambda p: shutter(p, "vulkan"),
       "shutter_compute": lambda p: shutter(p, "compute")})
