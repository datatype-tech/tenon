"""Exercise the waveform, fake microphone and speech preview in a real Chromium tab."""
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import wave

from common import EXE, ROOT
from ide_host import live


def recording(path):
    with wave.open(str(path)) as src:
        assert src.getsampwidth() == 2 and src.getframerate() == 48000
        count = src.getnframes() * src.getnchannels()
        data = struct.unpack(f"<{count}h", src.readframes(src.getnframes()))
        return src.getnchannels(), data


def main():
    node, chrome = sys.argv[2:]
    with tempfile.TemporaryDirectory(prefix="tenon-wave-") as folder:
        root = Path(folder) / "Rehearsal"
        subprocess.run([EXE, "init", root, "--template", "motion"], check=True, timeout=60)
        with live("editor", root) as request:
            env = os.environ.copy()
            env.setdefault("CHROME", chrome)
            subprocess.run([node, ROOT / "tests/portable/ide_sound.mjs", request.url], env=env, check=True, timeout=160)
            uri = "/editor/api/media?path=assets/Studio.wav"
            raw = (root / "assets/Studio.wav").read_bytes()
            for interval, data in [("0-43", raw[:44]), ("-83", raw[-83:]), ("2017-", raw[2017:]),
                                   ("100-200", raw[100:201]), ("144-999999", raw[144:])]:
                assert request(uri, status=206, headers={"Range": "bytes=" + interval}, raw=True) == data
            for interval in ("-0", "123-34", "1000000-"):
                assert request(uri, status=416, headers={"Range": "bytes=" + interval}, raw=True) == b""
            assert request(uri, headers={"Range": "bytes=2-4", "If-Range": '"older"'}, raw=True) == raw
        assets = root / "assets"
        n, original = recording(assets / "Studio.wav")
        assert n == 2 and len(original) == 96000 and max(original) == 8192
        n, samples = recording(assets / "Studio 剪辑.wav")
        assert n == 1 and len(samples) == 38400 and 29190 <= max(samples) <= 29210
        assert samples[0] == samples[-1] == 0 and samples[960] == max(samples)
        assert samples[:960] == samples[::-1][:960]
        n, voice = recording(assets / "录音.wav")
        assert n == 1 and len(voice) > 4800
        film = assets / "Rehearsal.film.json"
        saved = json.loads(film.read_bytes())
        assert saved["processors"][1] == ["delay", 1, 93, .42, .66]
        assert [(key, len(rows)) for key, rows in saved["inserts"]] == [
            ("music", 5), ("effects", 5), ("ambience", 4), ("dialogue", 4)]
        assert dict(saved["inserts"])["music"][-1] == ["duck", 4, "dialogue", -18, 3, 8, 120]
        assert dict(saved["inserts"])["effects"][1][2] == 128
        assert saved["mix"] == [["master", [[0, 0.5, "smooth"]]]]
        for bus, offset in [("music", .1), ("effects", .2), ("ambience", .3)]:
            assert saved[bus] == [[0, "Studio 剪辑.wav", 1, offset, .25, .1, .1, True]]
        assert saved["speech"] == [[0, "Studio 剪辑.wav", 0, 1]]
        subprocess.run([EXE, "render", "--scene", assets / "Rehearsal.tnm", "--headless", "--backend", "cpu",
                        "--quality", "live", "--width", "320", "--height", "180", "--timeline", film,
                        "--time", "0.25", "-o", root / "still.png"], check=True, timeout=60)


if __name__ == "__main__":
    main()
