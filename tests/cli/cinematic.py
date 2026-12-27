from common import check, png, pfm, run
import os
import subprocess
from common import EXE, ROOT


def opening(root):
    base = ("--scene", "prologue", "--width", 128, "--height", 72, "--bounces", 0,
            "--spp", 1, "--no-denoise")
    for lang in ("en", "zh"):
        run(*base, "--lang", lang, "--time", 1.8, "-o", root / (lang + ".png"))
    assert (root / "en.png").read_bytes() != (root / "zh.png").read_bytes()
    run(*base, "--time", 1.8, "--no-hud", "-o", root/"clean.png")
    assert (root/"clean.png").read_bytes() != (root/"zh.png").read_bytes()
    run(*base, "--time", 1.4, "--frames", 4, "--fps", 5, "--aov-dir", root/"aov",
        "--sequence", root/"all", "-o", root/"end.png")
    assert (root/"all/frame_000002.png").read_bytes() == (root/"zh.png").read_bytes()
    run(*base, "--time", 1.4, "--frames", 4, "--fps", 5, "--from-frame", 2,
        "--sequence", root/"part", "-o", root/"resume.png")
    assert (root/"part/frame_000002.png").read_bytes() == (root/"zh.png").read_bytes()
    run(*base, "--time", 1.4, "--frames", 2, "--fps", 5, "--aov-dir", root/"cut",
        "--history", 0.95, "-o", root/"cut.png")
    assert max(map(abs, pfm(root/"cut/motion.pfm", 128, 72, 3))) == 0.0
    run(*base, "--clip", "Walk", expect=2)


def intro(root):
    def play(*args):
        command = [EXE, "play", "--backend", "cpu", "--headless", "--width", "128", "--height", "72",
                   *map(str, args)]
        env = dict(os.environ, VK_DRIVER_FILES="/nonexistent", SDL_VIDEODRIVER="invalid")
        return subprocess.check_output(command, text=True, timeout=70, cwd=root, env=env)

    log = play("--intro", "--demo", "--fps", 24, "--record", "intro.tnr", "-o", "demo.png")
    assert "won" in log and "1440 ticks" in log
    assert "won" in play("--replay", "intro.tnr", "--fps", 30, "-o", "repeat.png")
    assert (root/"demo.png").read_bytes() == (root/"repeat.png").read_bytes()
    log = play("--intro", "--frames", 50, "--record", "partial.tnr", "-o", "still.png")
    assert "tick 0" in log
    png(root/"still.png", 128, 72)
    # Pause one tick, wait ten, resume, then skip and press Start.
    size = 255*255*256
    def code(length, command):
        return str(size*length + command*65025 + 127*256)
    (root/"skip.tnr").write_text("TENON 2 60 INTRO\n" + "\n".join([
        code(1, 32), code(10, 0), code(1, 32), code(1, 16), code(2, 0), code(1, 16), code(5, 0)]))
    assert "running | tick 5" in play("--replay", "skip.tnr", "-o", "skip.png")


def wind(root):
    base = ("--scene", "wind", "--width", 132, "--height", 76, "--bounces", 0,
            "--spp", 1, "--no-denoise", "--lod", 2, "--clip", "Salute")
    run(*base, "--frames", 3, "--fps", 5, "--sequence", root/"wind", "-o", root/"last.png")
    frames = sorted((root/"wind").glob("*.png"))
    assert len(set(f.read_bytes() for f in frames)) == 3
    run(*base, "--time", 0.4, "-o", root/"seek.png")
    assert (root/"seek.png").read_bytes() == frames[-1].read_bytes()
    for v in (0, 26):
        run(*base, "--time", 0.4, "--wind", v, "-o", root/f"wind-{v}.png")
    assert (root/"wind-0.png").read_bytes() != (root/"wind-26.png").read_bytes()


def timeline(root):
    import json
    asset = ROOT / "samples/timelines/Watch.json"
    base = ("--scene", ROOT / "samples/levels/MoonGate.tnm", "--width", 192, "--height", 108,
            "--quality", "live", "--lod", 2, "--fps", 10)
    output = root / "single.png"
    run(*base, "--timeline", asset, "--time", 3.1, "-o", output)
    png(output, 192, 108)
    run(*base, "--timeline", asset, "--frames", 32, "-o", root / "frames.png")
    assert output.read_bytes() == (root / "frames.png").read_bytes()
    run(*base, "--timeline", asset, "--time", 3.1, "--lang", "en", "-o", root / "en.png")
    assert output.read_bytes() != (root / "en.png").read_bytes()
    run(*base, "--timeline", asset, "--time", 3.1, "--no-hud", "-o", root / "no.png")
    assert output.read_bytes() != (root / "no.png").read_bytes()
    run(*base, "--timeline", asset, "--time", 1.6, "--frames", 2, "--history", 0.95,
        "--aov-dir", root / "cut", "-o", root / "cut.png")
    assert max(map(abs, pfm(root / "cut/motion.pfm", 192, 108, 3))) == 0
    temp = root / "edited.json"
    temp.write_text('{"version":1,"duration":1}')
    run(*base, "--timeline", temp, "-o", root / "empty.png")
    for patch in [dict(version=97), dict(objects=[["Missing",[]]]), dict(face=[["bad",0,1,2,1]]),
                  dict(camera=[[0,[0,0,0],[0,0,0],40,1,0,True]]), dict(bars="true"),
                  dict(clips=[["Walk",2,1,0,True]]), dict(captions=[[0,17,"X","Y"]]),
                  dict(markers=[[3,"B"],[1,"A"]]), dict(fade=9), dict(unknown=[])]:
        temp.write_text(json.dumps({**json.loads(asset.read_text()), **patch}))
        log = run(*base, "--timeline", temp, "-o", root / "bad.png", expect=1)
        assert "Tenon timeline:" in log and not (root / "bad.png").exists()
    run(*base, "--timeline", asset, "--clip", "Idle", "-o", root / "bad.png", expect=1)
    result = subprocess.run([EXE, "snapshot", root / "snap", "--scene", ROOT / "samples/levels/MoonGate.tnm",
                             "--timeline", asset, "--time", "3.1", "--lod", "2"],
                            text=True, capture_output=True, timeout=60)
    assert result.returncode == 0, result
    assert list((root / "snap").glob("*.gltf"))


check(dict(prologue=opening, intro=intro, wind=wind, timeline=timeline))
