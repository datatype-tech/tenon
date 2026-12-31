"""Exercise the Arc Relay project, including both midair scene switches."""
import json
import wave

from common import png


def controls(root, cli, game):
    """Drive an independent replay through pause, re-centring, a miss, finish and restart."""
    words = ["TENON 1 60"]
    ticks = 0

    def push(count=1, move=0, aim=0, buttons=0):
        nonlocal ticks
        ticks += count
        words.append(str(((count*256+buttons)*255+127+aim*127)*255+127+move*127))
        return ticks

    left = push(20, move=-1)
    push(buttons=32)
    paused = push(25, move=1, aim=1)
    push(buttons=32)
    right = push(18, move=1)
    reset = push(buttons=64)
    push(buttons=1)
    last = push(810, aim=1)
    restart = push(buttons=1)
    (root/"manual.tnr").write_text("\n".join(words)+"\n")
    cli(root, "--replay", "manual.tnr", "--watch", "relay", "--trace", "run.json",
        "--save-dir", "partial", "--headless", "--no-audio", "--backend", "cpu",
        "--width", 192, "--height", 108, "--fps", 1, "--frames", 16, "-o", "manual.png", exe=game)
    events = json.loads((root/"run.json").read_bytes())["traceEvents"]
    checks = [e["args"]["script"] for e in events if e.get("name") == "checkpoint"]
    rows = {e["tick"]: e["values"] for e in checks if e["point"] == "relay"}
    assert len(rows) == ticks
    assert rows[left] == rows[paused] and rows[left]["lane"] == -1 and rows[right]["lane"] == 1
    assert rows[reset] == rows[restart] and rows[reset]["clock"] == rows[reset]["score"] == 0
    assert rows[last]["crossings"] == rows[last]["zone"] == 2
    assert rows[last]["air"] == 0 and rows[last]["score"] == 1
    assert not (root/"partial/relay.json").exists()


def check(root, cli):
    project = root/"环跃 Arc Relay"
    cli(root, "init", project, "--template", "relay")
    assert "0 errors" in cli(root, "assets", project, "--strict")
    assert "DroidSansFallbackFull.ttf" in (project/"tenon.assets").read_text()
    level = project/"assets/Track.tnm"
    assert "entity Gate9" in level.read_text()
    common = ["--headless", "--backend", "cpu", "--lang", "zh", "--width", 192, "--height", 108,
              "--frames", 14, "--fps", 1, "--save-dir", "本地 成绩"]
    expected = "9/9 hoops | race 673 | transfers 2 | in air 2"
    text = cli(root, "run", project, "--", *common, "--demo", "--record", "pass.tnr",
               "--audio-out", "a.wav", "-o", "a.png")
    assert expected in text, text
    png(root/"a.png", 192, 108)
    score = root/"本地 成绩/relay.json"
    assert json.loads(score.read_bytes()) == {"version": 1, "data": {"best": 673}}
    game = project/"build/game"
    log = cli(root, *common, "--replay", "pass.tnr", "--audio-out", "b.wav", "-o", "b.png", exe=game)
    assert expected in log
    with wave.open(str(root/"a.wav")) as stream:
        assert stream.getnframes() == 14*48000 and any(stream.readframes(stream.getnframes()))
    for ext in ("png", "wav"):
        assert (root/f"a.{ext}").read_bytes() == (root/f"b.{ext}").read_bytes()
    controls(root, cli, game)
    # Move a hoop in TML. Recorded inputs should miss it, but the pilot reads the new position.
    source = level.read_text()
    updated = source.replace("pos=-1.8,0.86,-21;", "pos=1.8,0.86,-21;")
    assert updated != source
    level.write_text(updated)
    replay = cli(root, *common, "--replay", "pass.tnr", "--no-audio", "-o", "moved.png", exe=game)
    assert "8/9 hoops" in replay, replay
    assert expected in cli(root, *common, "--demo", "--no-audio", "-o", "adapt.png", exe=game)
