"""Compare complete linear films, motion guides and display images across CPU lanes."""
from common import EXE, check, run
import subprocess


def fixture(root):
    env = root / "Sky.hdr"
    data = bytearray(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 16 +X 32\n")
    for y in range(16):
        data.extend((2, 2, 0, 32))
        for k in range(4):
            data.append(32)
            data.extend((x * 6, 170 - y * 7, 150, 131 if x == y else 128)[k] for x in range(32))
    env.write_bytes(data)
    level = root / "Glass.tnm"
    level.write_text("""level Glass {
        entity Lens { type=camera; pos=0,0,2; target=0,0,0; focus=2; aperture=0.02; }
        entity Sky { type=sky; environment="Sky.hdr"; yaw=33; exposure=-0.5; }
        entity Pane { type=box; pos=0,0,0; size=1,1,0.4; transmission=1; roughness=0;
            ior=1.52; color=1,0.95,0.9; attenuation_color=0.25,0.5,1; attenuation_distance=0.45; }
        entity Floor { type=box; pos=0,-0.55,0; size=7,0.1,7; roughness=0.18; }
    }""")
    return level


def check_lanes(root):
    for i, (scene, options) in enumerate([
        ("studio", ["--frames", 3, "--orbit", 8, "--shutter", 270, "--aa", "fxaa"]),
        (fixture(root), ["--ssaa", 2, "--anisotropy", 16]),
        ("burst", ["--time", 0.35, "--no-denoise"]),
        ("meridian", ["--spp", 2, "--bounces", 2]),
        ("ridge", ["--ortho", 6, "--spp", 1]),
    ]):
        first = None
        for count in [1, 4, 3, 0]:
            stem = root / f"c{i}-t{count}"
            exr, png = stem.with_suffix(".exr"), stem.with_suffix(".png")
            log = run("--scene", scene, "--width", 83, "--height", 47, "--seed", 2147483647,
                      "--threads", count, "--profile", "--quality", "photo", "--spp", 4,
                      "--bounces", 5, "--save-film", exr, "-o", png, *options)
            if count:
                assert f"CPU path tracer | {count} thread(s)" in log, log
            pair = exr.read_bytes(), png.read_bytes()
            if first is None:
                first = pair
            assert pair[0] == first[0], (scene, count, "raw")
            assert pair[1] == first[1], (scene, count, "display")
    # Isolated Bid live workers must agree through odd scanlines, camera
    # changes, smoke composition and successive material changes. Optional
    # native builds own their own scanline scheduler.
    for scene, extra in [("gallery", []), ("burst", ["--time", .25, "--ortho", 6]),
                         ("meridian", ["--frames", 2, "--orbit", 5])]:
        output = root / "preview.pfm"
        first = None
        for count in (1, 4, 3, 0):
            log = run("--scene", scene, "--width", 135, "--height", 79, "--threads", count,
                      "--quality", "live", "--profile", "--bounces", 0, "--no-denoise",
                      "-o", output, *extra)
            if "CPU live | native" not in log:
                assert "CPU live | Bid" in log, log
                if count:
                    assert f"CPU live | Bid | {count} thread(s)" in log, log
            frame = output.read_bytes()
            if first is None:
                first = frame
            assert frame == first, (scene, count)
    # Capture is copied when the game callback is invoked. The shared
    # profiler must still report the number of joined CPU participants.
    game = subprocess.run([EXE, "play", "--game", "meridian", "--demo", "--no-audio",
                           "--headless", "--frames", "1", "--quality", "photo", "--spp", "2",
                           "--width", "96", "--height", "54", "--profile", "--backend", "cpu",
                           "--threads", "3", "-o", root / "play.png"],
                          capture_output=True, text=True, timeout=60)
    assert game.returncode == 0, game.stderr
    assert "CPU path tracer | 3 thread(s)" in game.stdout, game.stdout
    for invalid in [-1, 65, "3.5", "many"]:
        run("--threads", invalid, "-o", root / "bad.png", expect=2)
    assert not (root / "bad.png").exists()


check({"threads": check_lanes})
