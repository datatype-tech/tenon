"""Decode exported frames and sound, including failure and publication paths."""
from array import array
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import wave

exe = Path(sys.argv[1]).resolve()
encoder = os.environ.get("TENON_FFMPEG") or shutil.which("ffmpeg")
if not encoder:
    print("Video integration requires ffmpeg or TENON_FFMPEG")
    sys.exit(77)


def cli(*args, expect=0, tool=encoder, progress=False):
    env = dict(os.environ, TENON_FFMPEG=tool, VK_DRIVER_FILES="/invalid")
    env["TENON_VIDEO_PROGRESS"] = "1" if progress else "0"
    p = subprocess.run([exe, *map(str, args)], env=env, cwd=root, capture_output=True,
                       text=True, timeout=120)
    assert p.returncode == expect, (p.returncode, p.stdout, p.stderr)
    assert not list(root.rglob(".tenon-film-*"))
    if not progress:
        assert "Tenon video frame" not in p.stderr
    return p.stdout + p.stderr


def media(path, *args):
    return subprocess.check_output([encoder, "-nostdin", "-v", "error", "-i", path, *args, "-"],
                                   timeout=30)


def video(path, width, height, count):
    data = media(path, "-map", "0:v:0", "-vsync", "0", "-pix_fmt", "rgb24", "-f", "rawvideo")
    size = width * height * 3
    assert len(data) == size * count, (len(data), size, count)
    assert max(data) - min(data) > 60
    return data


def soundtrack(path, frames):
    data = media(path, "-map", "0:a:0", "-ac", "2", "-ar", "48000", "-f", "s16le")
    # Decoder padding at the end is bounded by one AAC frame.
    assert abs(len(data) // 4 - frames) <= 1024 and any(data)


def timeline(args):
    # One short impulse train in the left channel, deliberately off the
    # video frame grid. The timeline draft and its assets live apart.
    audio = root / "脚本"
    audio.mkdir()
    sound = audio / "voice.wav"
    with wave.open(str(sound), "wb") as w:
        w.setparams((2, 2, 48000, 0, "NONE", ""))
        w.writeframes(array("h", (v for i in range(2400) for v in (9000 if i % 64 < 32 else -9000, 0))).tobytes())
    doc = audio / "Scene.film.json"
    draft = root / "draft.json"
    doc.write_text('{"version":1,"duration":2,"bars":false}')
    draft.write_text(json.dumps({"version": 1, "duration": .25, "speech": [[.127, "voice.wav", 0, .8]]}))
    base = ["render", "--timeline", doc, "--timeline-draft", draft, "--no-hud", "--scene", "studio", *args]
    cli(*base, "--video", "loop.webm")
    cli(*base, "--once", "--time", .1, "--video", "excerpt.mp4")
    log = cli(*base, "--no-audio", "--video", "muted.mp4")
    assert " | silent | " in log
    for file, starts in (("loop.webm", [6096, 18096]), ("excerpt.mp4", [1296])):
        pcm = array("h", media(root / file, "-map", "0:a:0", "-ac", "2", "-ar", "48000", "-f", "s16le"))
        assert abs(len(pcm)//2 - 24000) <= 1024
        left = pcm[::2]
        for i in starts:
            # Allow a codec transient at each end, well below one video frame.
            assert max(map(abs, left[max(0, i-1250):i-500])) < 1000
            assert max(map(abs, left[i+500:i+1500])) > 3000
            assert max(map(abs, left[i+3200:i+4100])) < 1000
        if len(starts) == 1:
            assert max(map(abs, left[6000:])) < 1000
    assert doc.read_text() == '{"version":1,"duration":2,"bars":false}'
    cli("render", "--timeline-draft", draft, expect=2)


with tempfile.TemporaryDirectory(prefix="tenon video ") as directory:
    root = Path(directory)
    options = ["--backend", "cpu", "--width", 160, "--height", 90, "--quality", "live",
               "--frames", 12, "--fps", 24]
    timeline(options)
    src = root / "shots/逐潮 $(echo hello).mp4"
    log = cli("play", "--game", "voyage", "--demo", "--record", "input.tnr",
              "--audio-out", "mix.wav", *options, "-o", src, progress=True)
    frames = [line.split()[-1] for line in log.splitlines() if line.startswith("Tenon video frame ")]
    assert frames == [str(i) for i in range(1, 13)]
    assert "12 frames drawn" in log and " | audio | " in log
    with wave.open(str(root / "mix.wav")) as audio:
        assert audio.getnframes() == 24000
    movie = video(src, 160, 90, 12)
    assert movie[:43200] != movie[-43200:]
    soundtrack(src, 24000)
    web = root / "replay.webm"
    cli("play", "--game", "voyage", "--replay", "input.tnr", *options, "--video", web)
    video(web, 160, 90, 12)
    soundtrack(web, 24000)
    assert not list(root.rglob("*.png"))
    odd = root / "lens.mp4"
    cli("render", "--backend", "cpu", "--spp", 1, "--width", 95, "--height", 53, "--fps",
        "23.976", "--frames", 3, "--orbit", 4, "--sequence", "seq", "--video", odd)
    video(odd, 96, 54, 3)
    assert len(list((root / "seq").glob("*.png"))) == 3
    saved = src.read_bytes()
    cli("render", *options, "-o", src, expect=1)
    assert src.read_bytes() == saved
    for args in (["--window"], ["--from-frame", 1], ["--video", "test.png"]):
        cli("render", *options, *args, "-o", "bad.mp4", expect=2)
    cli("render", "--video", "bad.mp4", expect=2)
    assert "TENON_FFMPEG" in cli("render", *options, "-o", "bad.mp4", tool="/missing",
                                 expect=1)
    cli("render", *options, "-o", "bad.mp4", tool="/bin/false", expect=1)
    assert not (root / "bad.mp4").exists()
    cli("init", "Lamp")
    dest = root / "project.mp4"
    log = cli("package", "Lamp", "--target", "video", "-o", dest, "--", *options)
    assert " | silent | " in log
    video(dest, 160, 90, 12)
    cli("package", "Lamp", "--target", "video", "-o", dest, expect=2)
    cli("package", "Lamp", "--target", "video", "-o", "bad.txt", expect=2)
