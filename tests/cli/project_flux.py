"""Build Flux Core from its template and exercise its editable player and drone abilities."""
import json
import wave

from common import png


def controls(root, cli, game):
    """Use independent inputs for pause edges, delayed impacts, damage, loss and recovery."""
    words = ["TENON 1 60"]
    ticks = 0

    def push(count=1, move=0, buttons=0):
        nonlocal ticks
        ticks += count
        words.append(str(((count*256+buttons)*255+127)*255+127+move*127))
        return ticks

    push(buttons=2)
    live = push(9)
    push(move=1, buttons=35)
    push(45, move=1, buttons=3)
    resume = push(buttons=32)
    hit = push(2)
    nova = push(buttons=1)
    moved = push(20, move=-1)
    reset = push(buttons=64)
    over = push(400)
    retry = push(buttons=1)
    right = push(16, move=1, buttons=2)
    (root/"manual.tnr").write_text("\n".join(words)+"\n")
    cli(root, "--replay", "manual.tnr", "--watch", "flux", "--trace", "run.json",
        "--save-dir", "partial", "--headless", "--no-audio", "--backend", "cpu",
        "--width", 192, "--height", 108, "--fps", 1, "--frames", 9, "-o", "manual.png", exe=game)
    events = json.loads((root/"run.json").read_bytes())["traceEvents"]
    checks = [e["args"]["script"] for e in events if e.get("name") == "checkpoint"]
    rows = {e["tick"]: e["values"] for e in checks if e["point"] == "flux"}
    assert len(rows) == ticks and rows[live]["bolt"] == 2
    assert rows[live]["flux"] == 50 and all(rows[t] == rows[live] for t in range(live+1, resume+1))
    assert rows[hit-1]["hits"] == 0 and rows[hit]["hits"] == 1
    assert rows[nova]["hits"] == 4 and rows[nova]["shield"] == 1 and rows[nova]["flux"] == 0
    assert rows[moved]["warning"] == 37 and rows[moved]["x"] < -1
    assert {r["hull"] for r in rows.values()} == {0, 2, 4, 6}
    assert rows[over]["hull"] == 0 and rows[retry] == rows[reset] == rows[1]
    assert rows[right]["x"] > 1 and rows[right]["hits"] == 1
    assert not (root/"partial/flux.json").exists()


def check(root, cli):
    project = root/"熔核 Flux Core"
    cli(root, "init", project, "--template", "flux")
    report = cli(root, "assets", project, "--strict")
    assert "0 errors" in report and "warning" not in report, report
    assert "entity Ship" in (project/"assets/Flux.tnm").read_text()
    rules = project/"assets/tenon.abilities.json"
    common = ["--headless", "--backend", "cpu", "--lang", "zh", "--width", 192, "--height", 108,
              "--frames", 14, "--fps", 1, "--save-dir", "本地 成绩"]
    expected = "9/9 drones | clock 711 | hull 6 | hits 36 | peak 3 | blocks 1 | dodges 3"
    first = cli(root, "run", project, "--", *common, "--demo", "--record", "pass.tnr",
                "--audio-out", "a.wav", "-o", "a.png")
    assert expected in first, first
    png(root/"a.png", 192, 108)
    score = root/"本地 成绩/flux.json"
    assert json.loads(score.read_bytes()) == {"version": 1, "data": {"best": 711}}
    game = project/"build/game"
    replay = cli(root, *common, "--replay", "pass.tnr", "--audio-out", "b.wav", "-o", "b.png", exe=game)
    assert expected in replay, replay
    with wave.open(str(root/"a.wav")) as stream:
        assert stream.getnframes() == 14*48000 and any(stream.readframes(stream.getnframes()))
    for ext in ("png", "wav"):
        assert (root/f"a.{ext}").read_bytes() == (root/f"b.{ext}").read_bytes()
    controls(root, cli, game)

    # Shorten the cooldown below the default travel time. Shots must still reach the target.
    data = json.loads(rules.read_bytes())
    next(row for row in data["abilities"] if row["id"] == "Pulse")["cooldown"] = 6
    rules.write_text(json.dumps(data))
    fast = cli(root, *common, "--demo", "--no-audio", "-o", "fast.png", exe=game)
    assert expected not in fast and "9/9 drones" in fast, fast
    assert 0 < json.loads(score.read_bytes())["data"]["best"] < 711
