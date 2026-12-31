"""Verify fixed-step visual rules in generated games and recorded playbacks."""
import json


def check_abilities(root, game, binary, cli, args, tree):
    """A held button reaches game code only when a charged action commits."""
    folder = game / "assets"
    path = folder / "tenon.abilities.json"
    logic = folder / "tenon.logic.json"
    behavior = folder / "tenon.behavior.json"
    path.write_text(json.dumps({
        "version": 1, "attributes": [{"id": "Energy", "max": 7}],
        "effects": [{"id": "Drain", "attribute": "Energy", "amount": -1}],
        "abilities": [{"id": "Shoot", "button": "fire", "trigger": "hold", "cooldown": 2,
                       "resource": "Energy", "cost": 2, "effects": ["Drain"]}]}))
    logic.write_text(json.dumps({"version": 1, "nodes": [
        {"id": "Step", "op": "event", "key": "tick", "next": "Use"},
        {"id": "Use", "op": "command", "key": "fire", "value": 1}]}))
    tree["inputs"]["goal"] = "ability.attribute.Energy"
    behavior.write_text(json.dumps(tree))
    for cmd, filename in [(["--demo", "--record"], "cast.png"), (["--replay"], "repeat.png")]:
        log = cli(root, *args, *cmd, "cast.tnr", "--watch", "ai.Follow", "-o", filename, exe=binary)
        trace = [json.loads(s[13:])["values"] for s in log.splitlines() if s.startswith("TENON_SCRIPT ")]
        assert [r["var.goal"] for r in trace] == [4, 4, 1, 1, 1, 1], trace
    assert (root / "cast.png").read_bytes() == (root / "repeat.png").read_bytes()
    def snapshots(rule):
        log = cli(root, *args, "--replay", "cast.tnr", "--watch", rule, exe=binary)
        return [json.loads(s[13:]) for s in log.splitlines() if s.startswith("TENON_SCRIPT ")]

    probe = snapshots("ability.Shoot")
    assert len(probe) == 6 and all(r["file"] == "assets/tenon.abilities.json" for r in probe)
    assert [r["values"]["fired"] for r in probe] == [1, 0, 1, 0, 0, 0]
    assert [r["values"]["reason"] for r in probe] == ["", "cooldown", "", "cooldown", "cost", "cost"]
    assert [r["tick"] for r in snapshots("ability.Shoot:var.Energy<4")] == [3, 4, 5, 6]
    assert [r["values"]["fire"] for r in snapshots("step")] == [True, False, True, False, False, False]
    assert not snapshots("ability.Missing")
    tree["inputs"]["goal"] = "ability.tag.Absent"
    behavior.write_text(json.dumps(tree))
    assert "unknown ability source" in cli(root, *args, "--demo", exe=binary, expect=1)
    path.write_text("{}")
    assert "tenon.abilities.json" in cli(root, *args, "--demo", exe=binary, expect=1)
    path.unlink()


def check_rules(root, game, binary, cli):
    logic = game / "assets/tenon.logic.json"
    logic.parent.mkdir(exist_ok=True)
    logic.write_text(json.dumps({"version": 1, "nodes": [
        {"id": "Step", "op": "event", "key": "tick", "next": "Turn"},
        {"id": "Turn", "op": "command", "key": "move", "value": -1, "next": "Count"},
        {"id": "Count", "op": "add", "key": "ticks", "value": 1}]}))
    behavior = logic.with_name("tenon.behavior.json")
    doc = {"version": 1, "root": "Follow", "blackboard": {"goal": 0, "x": 0},
           "inputs": {"goal": "logic.ticks"},
           "nodes": [{"id": "Follow", "op": "seek", "key": "x", "source": "goal", "speed": 30}]}
    behavior.write_text(json.dumps(doc))
    args = ["--headless", "--backend", "cpu", "--width", 96, "--height", 54, "--frames", 6, "--fps", 60]
    log = cli(root, *args, "--demo", "--record", "test.tnr", "--watch", "logic", "-o", "live.png", exe=binary)
    records = [json.loads(s[13:]) for s in log.splitlines() if s.startswith("TENON_SCRIPT ")]
    assert len(records) == 6, log
    assert all(r["values"] == {"node": "Count", "key": "ticks", "value": i+1} for i, r in enumerate(records))
    log = cli(root, *args, "--replay", "test.tnr", "--watch", "step", "-o", "replay.png", exe=binary)
    moves = [json.loads(s[13:])["values"]["move"] for s in log.splitlines() if s.startswith("TENON_SCRIPT ")]
    assert moves == [-1] * 6, log
    assert (root / "replay.png").read_bytes() == (root / "live.png").read_bytes()
    log = cli(root, *args, "--replay", "test.tnr", "--break", "logic.Turn:var.ticks==3",
              "-o", "node.png", exe=binary)
    hits = [json.loads(s[13:]) for s in log.splitlines() if s.startswith("TENON_SCRIPT ")]
    assert len(hits) == 1 and hits[0]["break"] and hits[0]["tick"] == 4, hits
    assert hits[0]["values"] == {"node": "Turn", "key": "move", "value": -1, "next": "Count",
                                 "var.ticks": 3, "op": "command", "hits": 1}
    assert (root / "node.png").read_bytes() == (root / "live.png").read_bytes()
    log = cli(root, *args, "--replay", "test.tnr", "--break", "ai.Follow:var.x==2.5",
              "-o", "agent.png", exe=binary)
    hits = [json.loads(s[13:]) for s in log.splitlines() if s.startswith("TENON_SCRIPT ")]
    assert len(hits) == 1 and hits[0]["break"] and hits[0]["tick"] == 5, hits
    assert hits[0]["values"]["var.goal"] == 5 and hits[0]["values"]["status"] == 2
    assert (root / "agent.png").read_bytes() == (root / "live.png").read_bytes()
    check_abilities(root, game, binary, cli, args, doc)
    doc["inputs"]["goal"] = "logic.missing"
    behavior.write_text(json.dumps(doc))
    assert "unknown variable logic.missing" in cli(root, *args, "--demo", exe=binary, expect=1)
    behavior.write_text("{}")
    assert "tenon.behavior.json" in cli(root, *args, "--demo", exe=binary, expect=1)
    behavior.unlink()
    logic.write_text('{"version":1,"nodes":[{"op":"unused"}]}')
    assert "tenon.logic.json" in cli(root, *args, "--demo", exe=binary, expect=1)
    logic.unlink()
