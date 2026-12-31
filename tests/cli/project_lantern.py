"""Check the desktop template and the score slots used by the offline game library."""
import json
from common import png, ROOT


def check(root, cli):
    project = root / "夜港 Night Quay"
    cli(root, "init", project, "--template", "lantern")
    source = ROOT / "templates/lantern"
    for name in ("bid.mod", "game.bid", "main.bid", "route.bid", "signs.bid", "quay.bid",
                 "tenon.assets", "assets/tenon.lantern.json"):
        assert (project / name).read_bytes() == (source / name).read_bytes()
    report = cli(root, "assets", project, "--strict")
    assert "0 errors" in report and "warning" not in report, report
    common = ["--headless", "--backend", "cpu", "--lang", "zh", "--width", 192, "--height", 108,
              "--frames", 10, "--fps", 1, "--no-audio", "--save-dir", "本地 成绩"]
    expected = "Night Quay | 600 ticks | 7/7 beacons | time 312"
    first = cli(root, "run", project, "--", *common, "--demo", "--record", "pass.tnr", "-o", "a.png")
    assert expected in first, first
    png(root / "a.png", 192, 108)
    score = root / "本地 成绩/night-quay.json"
    original = score.read_bytes()
    assert json.loads(original) == {"version": 1, "data": {"best": 312}}
    game = project / "build/game"
    replay = cli(root, *common, "--replay", "pass.tnr", "-o", "b.png", exe=game)
    assert expected in replay and (root / "a.png").read_bytes() == (root / "b.png").read_bytes(), replay

    rules = project / "assets/tenon.lantern.json"
    data = json.loads(rules.read_bytes())
    data["route"] = list(range(1, 8))
    rules.write_text(json.dumps(data))
    custom = cli(root, *common, "--demo", "-o", "custom.png", exe=game)
    assert expected not in custom and "7/7 beacons" in custom, custom
    key = score.with_name("night-quay-1234567-0101011.json")
    assert 0 < json.loads(key.read_bytes())["data"]["best"] < 312
    data["route"][0] = 2
    rules.write_text(json.dumps(data))
    bad = cli(root, *common, "--demo", "-o", "bad.png", exe=game, expect=1)
    assert "check assets/tenon.lantern.json" in bad
    assert score.read_bytes() == original
