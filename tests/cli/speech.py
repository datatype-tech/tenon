"""Sample a voiced shot out of order and exercise both BID game transports."""
from array import array
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import wave

from common import check, EXE, ROOT, run, png


def fixture(folder):
    audio = folder / "对话"
    audio.mkdir()
    # Silence, a low resonant test signal, a high one, then a constant
    # offset. The last part must close the mouth even with a large bias.
    with wave.open(str(audio / "signal.wav"), "wb") as w:
        w.setparams((1, 2, 48000, 0, "NONE", ""))
        w.writeframes(array("h", (0 if i < 12000 else 1800 if i >= 36000 else
                                  int(8500 * math.sin(i * (490 if i < 24000 else 2070)
                                                       * math.tau / 48000))
                                  for i in range(48000))).tobytes())
    return "对话/signal.wav"


def face(root):
    timeline = root / "shot.json"
    sound = fixture(root)
    base = ("--scene", ROOT / "samples/levels/MoonGate.tnm", "--width", 352, "--height", 198,
            "--timeline", timeline, "--quality", "live", "--lod", 2, "--fps", 10)
    # Include the rest-pose skin pass for the reference frame as well.
    doc = dict(version=1, duration=1.2, bars=False, face=[["Smile", 0, 0.5, 1, 0]], camera=[
        [0, [0.13, 1.86, 1.32], [0, 1.8, 0], 24, 1.35, 0, True]])

    def frame(t, **patch):
        timeline.write_text(json.dumps({**doc, **patch}))
        out = root / "frame.png"
        run(*base, "--time", t, "-o", out)
        png(out, 352, 198)
        return out.read_bytes()

    line = [[0, sound, 1, 1]]
    neutral = frame(0.1)
    assert frame(0.1, speech=line) == neutral
    front = frame(0.6, speech=line)
    back = frame(0.4, speech=line)
    assert len({neutral, front, back}) == 3
    run(*base, "--frames", 7, "-o", root / "many.png")
    assert (root / "many.png").read_bytes() == front
    assert frame(0.9, speech=line) == neutral
    assert frame(0.4, speech=[[0, sound, 0, 1]]) == neutral
    override = [["O", 0.25, 0.4, 0.65, 0.75]]
    assert frame(0.4, face=override) == frame(0.4, face=override, speech=line)
    for bad in [[[0, "../x.wav", 1, 1]], [[0, str(root / sound), 1, 1]], [[0, sound, 1.1, 1]],
                [[0, sound, 0, -1]], [[0.4, sound, 0, 1]], [*line, *line], [[0, "a.wav", 0]],
                [[0, "missing.wav", 0, 1]], [[0, "a.flac", 1, 1]], [[0, sound, None, 0]]]:
        timeline.write_text(json.dumps({**doc, "speech": bad}))
        log = run(*base, "-o", root / "bad.png", expect=1)
        assert "speech[" in log and not (root / "bad.png").exists()


def intro(root):
    # Resolve the private project's assets relative to this temporary binary.
    (root / "bin").mkdir()
    app = root / "bin/tenon"
    shutil.copy2(EXE, app)
    assets = root / "assets"
    assets.mkdir()
    sound = fixture(assets)
    env = dict(os.environ, TENON_ASSETS=str(ROOT / "samples"),
               LD_LIBRARY_PATH=str(EXE.parent.parent / "lib"))
    for game in ["crossing", "voyage"]:
        def mix(gain):
            doc = dict(version=1, duration=1.2, speech=[[0, sound, 1 if game == "crossing" else 0, gain]])
            (assets / "Intro.json").write_text(json.dumps(doc))
            wav = root / f"{game}-{gain}.wav"
            result = subprocess.run([app, "play", "--game", game, "--headless", "--intro",
                                     "--fps", "60", "--frames", "50", "--width", "160",
                                     "--height", "90", "--quality", "live", "--backend", "cpu",
                                     "--audio-out", wav, "--layout", "stereo",
                                     "-o", root / f"{game}.png"], timeout=60, env=env, cwd=root,
                                    capture_output=True, text=True)
            assert result.returncode == 0, result
            with wave.open(str(wav), "rb") as w:
                assert w.getnframes() == 40000 and w.getnchannels() == 2
                return array("h", w.readframes(40000))

        off, on = mix(0), mix(1)
        assert off[:24000] == on[:24000]
        assert max(abs(a - b) for a, b in zip(off[24000:], on[24000:])) > 1000


check(dict(speech=face, narration=intro))
