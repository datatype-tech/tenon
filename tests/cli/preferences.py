"""Check settings precedence and reproduction without a save folder."""
import json
import os
import subprocess
import wave
from common import EXE, check


def play(root, *opts, valid=True):
    command = [EXE, "play", "--backend", "cpu", "--quality", "live", "--width", "240",
               "--height", "135", "--headless", "--fps", "60", *map(str, opts)]
    env = dict(os.environ, VK_DRIVER_FILES="/invalid")
    proc = subprocess.run(command, text=True, capture_output=True, cwd=root, env=env, timeout=90)
    assert proc.returncode == (0 if valid else 2), (command, proc.stdout, proc.stderr)
    return proc.stdout + proc.stderr


def preferences(root):
    save = root / "settings.json"
    data = dict(volume=4, chinese=False, shake=False, climate=5)
    original = json.dumps(dict(version=1, data=data))
    save.write_text(original)
    for game in ("crossing", "voyage"):
        base = ("--game", game, "--save-dir", root)
        play(root, *base, "--settings", "--record", "open.tnr", "--frames", 75, "-o", "saved.png")
        header, state, *_ = (root / "open.tnr").read_text().splitlines()
        assert header == "TENON 4 60" and json.loads(state) == {**data, "style":"auto", "wind":-1}
        play(root, "--game", game, "--replay", "open.tnr", "-o", "played.png")
        assert (root / "played.png").read_bytes() == (root / "saved.png").read_bytes()
        play(root, *base, "--settings", "--lang", "zh", "--weather", "snow", "--wind", 2.75,
             "--record", "override.tnr", "--frames", 75, "-o", "changed.png")
        assert (root / "changed.png").read_bytes() != (root / "saved.png").read_bytes()
        state = json.loads((root / "override.tnr").read_text().splitlines()[1])
        assert state == {**data, "chinese":True, "style":"snow", "climate":0, "wind":2.75}
        play(root, *base, "--replay", "override.tnr", "--weather", "storm", "-o", "same.png")
        assert (root / "same.png").read_bytes() == (root / "changed.png").read_bytes()
        assert save.read_text() == original
    for state in ["[]", '{"volume":"broken"}', "{}", "X"*513]:
        (root / "bad.tnr").write_text("TENON 4 60\n" + state + "\n4269793280\n")
        play(root, "--replay", "bad.tnr", valid=False)
    save.write_text('{"version":99,"data":{}}')
    log = play(root, "--save-dir", root, "--settings", "--frames", 5, "-o", "fresh.png")
    assert "incompatible" in log and json.loads(save.read_text())["version"] == 99


def takeover(root):
    # Seek into the running game, preserve the intro, profile and action
    # history, and export only the samples after the branch point.
    for game in ("crossing", "voyage"):
        base = ("--game", game, "--layout", "stereo", "--demo")
        play(root, *base, "--intro", "--lang", "en", "--wind", 10.2, "--weather", "sunset",
             "--frames", 1000, "--audio-out", "all.wav", "--record", "full.tnr", "-o", "all.png")
        play(root, *base, "--resume", "full.tnr", "--resume-tick", 720, "--frames", 280,
             "--record", "branch.tnr", "--audio-out", "part.wav", "-o", "part.png")
        assert (root/"full.tnr").read_bytes() == (root/"branch.tnr").read_bytes()
        assert (root/"all.png").read_bytes() == (root/"part.png").read_bytes()
        with wave.open(str(root/"all.wav")) as a, wave.open(str(root/"part.wav")) as b:
            a.setpos(720*800)
            assert b.getnframes() == 280*800
            assert a.readframes(280*800) == b.readframes(280*800)
    baseline = (root/"full.tnr").read_bytes()
    for opts in (("--resume-tick", 3), ("--resume", "full.tnr", "--replay", "branch.tnr"),
                 ("--resume", "full.tnr", "--settings"), ("--resume", "missing.tnr"),
                 *(("--resume", "full.tnr", "--resume-tick", n) for n in ("x", -1, 0, 1001, "999999999"))):
        play(root, *opts, "--record", "full.tnr", valid=False)
    assert (root/"full.tnr").read_bytes() == baseline
    # A shorter recording can also be extended in place. Fast-forwarding
    # must not grant a new high score from the imported playthrough.
    log = play(root, "--game", "voyage", "--resume", "full.tnr", "--record", "full.tnr",
               "--frames", 5, "--save-dir", "new-player")
    assert "won" in log and not (root/"new-player/voyage.json").exists()
    assert (root/"full.tnr").read_bytes() != baseline
    assert "1005 ticks" in play(root, "--game", "voyage", "--replay", "full.tnr")
    for game in ("crossing", "voyage"):
        play(root, "--game", game, "--settings", "--record", "settings.tnr", "--frames", 65, "-o", "open.png")
        play(root, "--game", game, "--resume", "settings.tnr", "--resume-tick", 12,
             "--record", "continued.tnr", "--frames", 53, "-o", "restored.png")
        assert (root/"settings.tnr").read_bytes() == (root/"continued.tnr").read_bytes()
        assert (root/"open.png").read_bytes() == (root/"restored.png").read_bytes()


check(dict(preferences=preferences, takeover=takeover))
