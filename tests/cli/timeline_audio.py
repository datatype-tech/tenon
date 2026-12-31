"""Check individual WAV samples, cross-track cancellation, trims, silence and cut boundaries."""
from array import array
import json
import wave

from common import check, run


def write(path, channels):
    with wave.open(str(path), "wb") as out:
        out.setparams((2, 2, 48000, 0, "NONE", ""))
        out.writeframes(array("h", (v for sample in channels for v in sample)).tobytes())


def read(path, count):
    with wave.open(str(path), "rb") as data:
        assert (data.getframerate(), data.getnchannels(), data.getsampwidth()) == (48000, 2, 2)
        assert data.getnframes() == count, data.getnframes()
        pcm = array("h", data.readframes(count))
        return list(zip(pcm[::2], pcm[1::2]))


def mix(root):
    file = root / "audio.film.json"
    write(root / "a.wav", [(4000 if i < 1200 else 8000, 0) for i in range(2400)])
    write(root / "b.wav", [(0, 6000)] * 1200)
    write(root / "c.wav", [(-4000, 0)] * 1200)
    args = ("--width", 64, "--height", 36, "--quality", "live", "--timeline", file,
            "--fps", 24, "--frames", 6, "-o", root / "out.png")

    def render(name, doc, *options, expect=0):
        file.write_text(json.dumps(dict(version=1, duration=.125, **doc)))
        dest = root / "mix" / (name + ".wav")
        log = run(*args, "--audio-out", dest, *options, expect=expect, directory=root)
        if expect:
            assert not dest.exists(), log
            return log
        return read(dest, 12000)

    cue = [0, "a.wav", .125, .025, 1, 0, 0, True]
    doc = dict(music=[cue], effects=[[.025, "b.wav", .1, 0, 1, .025, .025, True]],
               ambience=[[0, "c.wav", .125, 0, .25, 0, 0, False]],
               speech=[[.05, "b.wav", 0, 1]],
               mix=[["master", [[0, .5, "linear"], [.125, 1, "linear"]]],
                    ["music", [[0, 1, "step"], [.075, .25, "step"]]],
                    ["dialogue", [[0, .5, "linear"]]]])
    result = render("loop", doc)
    assert result[:6000] == result[6000:]
    for i, (l, r) in enumerate(result[:6000]):
        master = .5 + .5 * i / 6000
        left = (8000 if i % 2400 < 1200 else 4000) * (1 if i < 3600 else .25)
        left -= 1000 if i < 1200 else 0
        right = 6000 * max(0, min(1, (i - 1200) / 1200, (4800 - i) / 1200))
        right += 3000 if 2400 <= i < 3600 else 0
        assert abs(l - left * master) <= 1 and abs(r - right * master) <= 1, (i, l, r, left, right)
    cut = render("excerpt", doc, "--time", .025, "--once")
    assert cut[:4800] == result[1200:6000] and set(cut[4800:]) == {(0, 0)}
    assert set(render("silence", {})) == {(0, 0)}
    a = dict(music=[[0, "a.wav", .125, .025, 4, 0, 0, True]],
             effects=[[0, "a.wav", .125, .025, 4, 0, 0, True]],
             ambience=[[0, "c.wav", .125, 0, 4, 0, 0, True]])
    clipped = render("clip", a)
    assert clipped[0] == (32767, 0) and abs(clipped[1200][0] - 16000) <= 1
    b = dict(music=[cue], mix=[["master", [[0, 0, "smooth"], [.1, 1, "smooth"]]]])
    smooth = render("curve", b)
    assert abs(smooth[1200][0] - 625) <= 1
    for index, invalid in enumerate((
        dict(music=[cue, cue]), dict(effects=[[0, "../a.wav", .1, 0, 1, 0, 0, False]]),
        dict(effects=[[0, "a.wav", .1, .05, 1, 0, 0, False]]),
        dict(ambience=[[0, "a.wav", .01, 0, 1, .007, .007, False]]),
        dict(mix=[["music", [[0, 1.1, "linear"]]]]), dict(mix=[["bad", [[0, 0, "step"]]]]),
        dict(mix=[["effects", [[0, 1, "linear"]]]] * 2),
    )):
        assert "timeline" in render("bad" + str(index), invalid, expect=1).lower()
    run(*args, "--audio-out", root/"mix/loop.wav", expect=2)
    assert read(root/"mix/loop.wav", 12000) == result
    run("--audio-out", "unused.wav", expect=2, directory=root)


check({"timeline_audio": mix})
