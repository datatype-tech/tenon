"""Exercise both the built-in pilot and independent command input through the real game loop."""
import json
import wave

from common import png


def controls(root, cli, binary):
    """Hold to repeat, pause, reset, solve with keys, hold confirm over the end and replay."""
    data = ["TENON 1 60"]
    ticks = 0

    def push(count=1, move=0, aim=0, buttons=0):
        nonlocal ticks
        ticks += count
        data.append(str(((count*256 + buttons)*255 + 127+aim*127)*255 + 127+move*127))
        return ticks

    repeat = push(33, 1)
    push(buttons=32)
    paused = push(36, -1)
    push(buttons=32)
    push(buttons=1)
    cleared = push(buttons=64)
    goals = []
    for level, (x, y) in enumerate([(-1, 2), (2, -2), (-4, -1)]):
        for _ in range(abs(x)):
            push(move=1 if x > 0 else -1)
            push()
        for _ in range(abs(y)):
            push(aim=1 if y > 0 else -1)
            push()
        goals.append(push(70 if level == 2 else 1, buttons=1))
        if level < 2:
            push(56)
    push()
    end = push(buttons=1)
    (root/"keys.tnr").write_text("\n".join(data)+"\n")
    cli(root, "--replay", "keys.tnr", "--headless", "--lang", "en", "--backend", "cpu",
        "--no-audio", "--width", 192, "--height", 108, "--frames", 12, "--fps", 1,
        "--watch", "dials", "--trace", "dials.json", "-o", "keys.png", exe=binary)
    events = json.loads((root/"dials.json").read_text())["traceEvents"]
    checks = [e["args"]["script"] for e in events if e.get("name") == "checkpoint"]
    rows = {e["tick"]: e["values"] for e in checks if e["point"] == "dials"}
    assert len(rows) == ticks
    assert rows[paused] == rows[repeat] == dict(left=8, right=5, moves=3, score=0)
    assert rows[cleared] == rows[end] == dict(left=5, right=5, moves=0, score=0)
    for tick, position in zip(goals, [(4, 7, 3, 1), (6, 3, 7, 2), (1, 9, 12, 3)]):
        assert tuple(rows[tick][key] for key in ("left", "right", "moves", "score")) == position


def check(root, cli):
    project = root/"对影 Counterform"
    log = cli(root, "init", project, "--template", "counterform")
    assert "525 pages" in log
    assert "0 errors" in cli(root, "assets", project, "--strict")
    assert (project/"assets/marble_bust_01/marble_bust_01.gltf").is_file()
    assert (project/"assets/Marble.tvg").read_bytes()[:4] == b"TVG1"
    shared = (project/"tenon.assets").read_text()
    assert "DroidSansFallbackFull.ttf" in shared and "bell.wav" in shared
    common = ["--headless", "--backend", "cpu", "--lang", "zh", "--width", 192, "--height", 108,
              "--frames", 12, "--fps", 1, "--save-dir", "成绩 01"]
    log = cli(root, "run", project, "--", *common, "--demo", "--audio-out", "a.wav",
              "--record", "solve.tnr", "-o", "a.png")
    assert "Counterform | 720 ticks | 3/3 poses | 12 moves" in log
    scores = root/"成绩 01/counterform.json"
    assert json.loads(scores.read_bytes()) == {"version": 1, "data": {"best": 12}}
    png(root/"a.png", 192, 108)
    binary = project/"build/game"
    cli(root, *common, "--replay", "solve.tnr", "--audio-out", "b.wav", "-o", "b.png", exe=binary)
    with wave.open(str(root/"a.wav")) as stream:
        assert stream.getnframes() == 12*48000 and any(stream.readframes(stream.getnframes()))
    for ext in ("wav", "png"):
        assert (root/f"a.{ext}").read_bytes() == (root/f"b.{ext}").read_bytes()
    better = b'{"version":1,"data":{"best":11}}'
    for value in (better, b'{"version":2,"data":{"best":45}}', b'incomplete'):
        scores.write_bytes(value)
        cli(root, *common, "--replay", "solve.tnr", "--no-audio", "-o", "again.png", exe=binary)
        assert scores.read_bytes() == value
    controls(root, cli, binary)
