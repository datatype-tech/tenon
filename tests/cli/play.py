"""Headless, event recording and readbacks from the same executable as the SDL game."""
import os
import subprocess
import sys
import wave

from common import EXE, check, png, run


def play(folder, *args, backend="cpu", window=False, expect=0):
    env = os.environ.copy()
    env.update(SDL_AUDIODRIVER="dummy", SDL_VIDEODRIVER="dummy" if window else "invalid")
    if backend == "cpu":
        env["VK_DRIVER_FILES"] = "/no-tenon-icd"
    command = [EXE, "play", "--window" if window else "--headless", "--backend", backend,
               "--width", "120", "--height", "68", *map(str, args)]
    p = subprocess.run(command, cwd=folder, env=env, timeout=90, text=True, capture_output=True)
    output = p.stdout + p.stderr
    assert "VUID-" not in output and "Validation Error" not in output, output
    if backend in ("vulkan", "compute") and p.returncode == 77:
        sys.exit(77)
    assert p.returncode == expect, (command, p.returncode, output)
    return output


def game(root):
    scores = []
    for fps in (24, 30, 60):
        cmd = ("--demo", "--record", "run.tnr") if fps == 24 else ("--replay", "run.tnr")
        file = root / f"{fps}.png"
        recording = file.with_suffix(".wav")
        log = play(root, *cmd, "--fps", fps, "--audio-out", recording, "-o", file)
        assert "won" in log and "seals 6/6" in log and "enemies 6/6" in log, log
        scores.append(log.splitlines()[0])
        png(file, 120, 68)
        with wave.open(str(recording)) as stream:
            assert stream.getnchannels() == 2 and stream.getframerate() == 48000
            assert stream.getnframes() == 14 * 48000
            assert any(stream.readframes(48000))
        assert recording.read_bytes() == (root / "24.wav").read_bytes()
        assert file.read_bytes() == (root / "24.png").read_bytes()
    assert len(set(scores)) == 1, scores


def channels(root):
    for layout, channels in (("stereo", 2), ("5.1", 6), ("7.1", 8)):
        path = root / f"{layout}.wav"
        play(root, "--demo", "--layout", layout, "--frames", 12, "--fps", 11, "--audio-out", path)
        with wave.open(str(path)) as audio:
            assert audio.getnchannels() == channels
            assert audio.getnframes() == round(12 * 48000 / 11)
    bad = root / "broken.tnr"
    for record in ("", "TENON 1 60\n25", "TENON 1 60\n1a", "TENON 1 60\n999999999999999"):
        bad.write_text(record)
        play(root, "--replay", bad, expect=2)
    play(root, "--record", "a.tnr", "--replay", "b.tnr", expect=2)
    play(root, "--layout", "Atmos", expect=2)
    play(root, "--audio-out", "sound.wav", window=True, expect=2)


def play_frames(root, backend):
    out = root / "scene.png"
    args = ["--demo", "--frames", 4, "--fps", 3, "--lang", "en"]
    play(root, *args, "--sequence", "frames", "-o", out, backend=backend)
    frames = sorted((root / "frames").glob("*.png"))
    assert len(frames) == 4
    assert len({p.read_bytes() for p in frames}) == 4
    assert frames[-1].read_bytes() == out.read_bytes()
    play(root, *args, "--no-hud", "-o", "clean.png", backend=backend)
    assert out.read_bytes() != (root / "clean.png").read_bytes()
    if backend == "cpu":
        play(root, *args, "--sequence", "resume", "--from-frame", 2)
        subset = sorted((root / "resume").glob("*.png"))
        assert len(subset) == 2
        assert all(p.read_bytes() == frames[i+2].read_bytes() for i, p in enumerate(subset))
        play(root, *args, "--no-audio", window=True)
        png(root / "tenon-game.png", 120, 68)


def library(root):
    log = run("--list-models")
    for name in ("Courier", "Sentry", "Gate", "Crate", "Lantern", "Bridge", "Watchtower", "Beacon"):
        scene = "builtin:" + name
        assert scene in log
        for lod in range(3):
            file = root / f"{name}{lod}.png"
            run("--scene", scene, "--lod", lod, "--width", 64, "--height", 64, "--bounces", 0,
                "--spp", 1, "-o", file, directory=root)
            png(file, 64, 64)
    run("--scene", "builtin:../bad", expect=2)
    run("--scene", "builtin:Courier", "--lod", "3", expect=2)


def settings(root):
    play(root, "--settings", "--fps", 24, "--frames", 24, "--record", "menu.tnr", "-o", "menu.png")
    tape = (root / "menu.tnr").read_text()
    assert tape.startswith("TENON 3 60\n")
    for fps in (30, 60):
        log = play(root, "--replay", "menu.tnr", "--fps", fps, "-o", "repeat.png")
        assert "title" in log and "60 ticks" in log
        assert (root / "menu.png").read_bytes() == (root / "repeat.png").read_bytes()
    play(root, "--frames", 60, "--fps", 60, "--record", "title.tnr", "-o", "title.png")
    assert (root / "title.tnr").read_text().startswith("TENON 1 60\n")
    assert (root / "title.png").read_bytes() != (root / "menu.png").read_bytes()
    for arg in ("--demo", "--intro", "--no-hud"):
        play(root, "--settings", arg, expect=2)
    play(root, "--settings", "--replay", "menu.tnr", expect=2)
    # Open, set the slider to 40%, change language and weather, disable shake, exit and start.
    def event(ticks=1, ui=0, bits=0):
        return str((255*255*256*ticks + bits*65025 + 127*256)*256 + ui)
    changes = [event(ui=i) for i in (1, 20, 5, 7, 4, 2)] + [event(bits=16), event(53)]
    (root / "changes.tnr").write_text("TENON 3 60\n" + "\n".join(changes))
    for fps in (24, 60):
        log = play(root, "--replay", "changes.tnr", "--fps", fps, "-o", f"{fps}.png",
                   "--audio-out", f"{fps}.wav")
        assert "running | tick 53" in log, log
    for suffix in ("png", "wav"):
        assert (root / f"24.{suffix}").read_bytes() == (root / f"60.{suffix}").read_bytes()


def voyage(root):
    for preview in (False, True):
        opts = ["--game", "voyage", "--quality", "live"]
        if preview:
            opts += ["--intro"]
        log = play(root, *opts, "--demo", "--record", "voyage.tnr", "--fps", 24, "-o", "end.png")
        assert "won | gates 5/5 | race ticks 485" in log, log
        log = play(root, "--game", "voyage", "--quality", "live", "--replay", "voyage.tnr",
                   "--fps", 60, "-o", "again.png")
        assert "won | gates 5/5 | race ticks 485" in log
        assert (root / "end.png").read_bytes() == (root / "again.png").read_bytes()
    play(root, "--game", "voyage", "--frames", 12, "--settings", "-o", "cfg.png")
    play(root, "--game", "voyage", "--frames", 12, "-o", "title.png")
    assert (root / "title.png").read_bytes() != (root / "cfg.png").read_bytes()
    play(root, "--game", "bad", expect=2)
    play(root, "--game", "voyage", "--frames", 5, "--audio-out", "sea.wav", "--demo")
    with wave.open(str(root / "sea.wav")) as audio:
        assert any(audio.readframes(8000))


check(dict(game=game, voyage=voyage, settings=settings, channels=channels, library=library, play_frames=lambda p: play_frames(p, "cpu"),
           play_vk=lambda p: play_frames(p, "vulkan"), play_compute=lambda p: play_frames(p, "compute")))
