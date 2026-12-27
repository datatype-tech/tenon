"""Render all nine exhibits and make the transport seek in either direction."""
import os
import subprocess
import wave

from common import EXE, check, png


def code(ticks, ui=0, mask=0):
    return str((ticks * 255 * 255 * 256 + mask * 65025 + 127 * 256) * 256 + ui)


def showcase(root):
    def play(name, *args, fps=1):
        dest = root / (name + ".png")
        command = [EXE, "play", "--game", "showcase", "--backend", "cpu", "--quality", "live",
                   "--headless", "--width", "224", "--height", "126", "--lod", "2",
                   "--fps", str(fps), "-o", dest, *map(str, args)]
        env = dict(os.environ, SDL_VIDEODRIVER="invalid", VK_DRIVER_FILES="/nonexistent")
        proc = subprocess.run(command, cwd=root, env=env, text=True, capture_output=True, timeout=110)
        assert proc.returncode == 0, (command, proc.stdout, proc.stderr)
        png(dest, 224, 126)
        return dest.read_bytes(), proc.stdout

    image, log = play("demo", "--demo", "--sequence", "tour", "--record", "tour.tnr")
    assert "Showcase | gallery | 1620 ticks | 9 / 9" in log, log
    frames = sorted((root / "tour").glob("frame_*.png"))
    assert len(frames) == len(set(p.read_bytes() for p in frames)) == 27
    assert play("replay", "--replay", "tour.tnr", fps=2)[0] == image

    def replay(name, rows, *args):
        (root / "control.tnr").write_text("TENON 3 60 INTRO\n" + "\n".join(rows) + "\n")
        pic, result = play(name, "--replay", "control.tnr", *args, fps=5)
        assert "Showcase | rehearsal" in result, result
        return pic

    hold = [code(1, 160), code(59)]
    focus = replay("seek", hold)
    assert replay("back", [code(1, 199), code(26), code(1, 160), code(32)]) == focus
    assert replay("step", [code(1, 161), code(1, 86), code(58)]) == focus
    assert replay("lang", hold, "--lang", "en") != focus
    assert replay("clean", hold, "--no-hud") != focus
    assert replay("storm", [code(1, 84), *hold]) != focus
    # At 0.5x, six seconds of real time reach exactly 50% of Watch.json.
    normal = replay("raw", hold, "--no-hud")
    assert replay("rate", [code(1, 85), code(359)], "--no-hud") == normal
    midday = replay("noon", [code(1, 88), *hold], "--no-hud")
    assert midday != normal
    assert replay("noon2", [code(1, 88), code(1, 110), *hold], "--no-hud") == midday
    assert replay("off", [code(1, 88), code(1, 88), *hold], "--no-hud") == normal
    first = replay("base", [code(60)])
    menu = replay("find", [code(60),code(1,89),code(23)])
    assert menu != first
    assert replay("cancel", [code(60),code(1,89),code(23),code(1,90)]) == first
    assert replay("search-return", [code(1,89),code(1,98),code(60)]) == first
    (root / "control.tnr").write_text("TENON 3 60\n" + "\n".join([code(1,89),code(5),code(1,96),code(53)]) + "\n")
    for flags in [[],["--no-hud"]]:
        _, result = play("find-flag", "--replay", "control.tnr", *flags)
        assert "Showcase | wind | 60 ticks" in result, result
    play("sound", "--frames", "2", "--audio-out", "loop.wav")
    with wave.open(str(root / "loop.wav")) as audio:
        assert audio.getnframes() == 96000 and any(audio.readframes(96000))


check(dict(showcase=showcase))
