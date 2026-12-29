"""Validate a model graph, edit a copy offline, then rebind it in the engine."""
import json
import os
from pathlib import Path
import shutil
import subprocess

from common import EXE, ROOT, check


def pose(root, model, graph):
    log = root / "pose.json"
    frame = root / "pose.png"
    args = [EXE, "render", "--scene", model, "--motion-pose", log, "--headless", "--backend", "cpu",
            "--quality", "live", "--tone", "filmic", "--width", "320", "--height", "180", "-o", frame]

    def render(steps, ok=True, extra=()):
        log.write_text(json.dumps({"graph": graph, "steps": steps}))
        frame.unlink(missing_ok=True)
        result = subprocess.run([*args, *extra], capture_output=True, text=True, timeout=60)
        if not ok:
            assert result.returncode == 2 and not frame.exists(), (steps, result.stderr)
            return
        assert not result.returncode, result.stderr
        label = "Tenon pose | "
        line = next(s for s in result.stdout.splitlines() if s.startswith(label))
        return json.loads(line[len(label):]), frame.read_bytes()

    first, idle = render([])
    assert first["state"] == "Idle" and first["steps"] == 0
    begin = {"dt": .1, "set": {"speed": .3}}
    data, blended = render([begin, {"dt": .09}])
    assert idle != blended and data["state"] == "Walk" and data["weight"] == .5
    stopped, image = render([begin, {"dt": .09, "fire": ["jump"]}])
    assert stopped["state"] == "Jump" and stopped["transition"] == 0 and blended == image
    assert "layers" not in first
    old = graph
    graph = json.loads((ROOT / "templates/motion/Courier.tnam").read_bytes())
    run = [{"dt": .01, "set": {"speed": 1}, "fire": ["salute"]}, {"dt": .06}, {"dt": .24}]
    mute, lowered = render(run)
    assert mute["state"] == "Run" and mute["layers"][0]["state"] == "Salute"
    assert mute["layers"][0]["amount"] == 0
    for amount in [.5, 1]:
        run[0]["set"]["raise"] = amount
        full, raised = render(run)
        assert raised != lowered and full["layers"][0]["name"] == "Gesture"
        assert full["layers"][0]["amount"] == amount and full["layers"][0]["weight"] == 1
    graph["layers"][0]["root"] = "Absent"
    render([], False)
    graph = old
    assert render([{"dt": .01, "set": {"speed": 1}}, {"dt": .06}, {"dt": .24}])[1] == lowered
    for invalid in (None, {}, [{"dt": 0}]*1025, [{"dt": -1}], [{"dt": "1"}],
                    [{"dt": 0, "fire": ["speed"]}], [{"dt": 0, "set": {"jump": 2}}],
                    [{"dt": .2, "wrong": 2}], [{"dt": 0, "set": {"speed": []}}]):
        render(invalid, False)
    render([], False, ("--clip", "Run"))


def motion(root):
    model = ROOT / "samples/library/characters/Courier_L2.glb"
    doc = ROOT / "samples/timelines/Courier.tnam"

    pose(root, model, json.loads(doc.read_bytes()))

    def run(*args, expect=0):
        p = subprocess.run([EXE, "motion", model, *args], text=True, capture_output=True, timeout=60)
        assert p.returncode == expect, (p.returncode, p.stdout[-600:], p.stderr)
        return p.stdout + p.stderr

    assert "4 states | 6 transitions | 2 signals" in run("--check", doc)
    summary = run("--check", ROOT / "templates/motion/Courier.tnam")
    assert "4 signals" in summary and "1 overlay" in summary
    report = root / "角色 动画.html"
    run("-o", report)
    assert '"entry":"Start"' in report.read_text()
    changed = root / "changed.tnam"
    data = json.loads(doc.read_bytes())
    data["states"][0]["clip"] = "Missing"
    changed.write_text(json.dumps(data))
    assert "unknown animation clip" in run("--graph", changed, "-o", report, expect=2)
    data["states"][0].update(name="</script>港口", clip="Idle")
    data["entry"] = data["states"][0]["name"]
    for edge in data["transitions"]:
        for key in ("from", "to"):
            if edge[key] == "Idle":
                edge[key] = data["entry"]
    changed.write_text(json.dumps(data))
    run("--graph", changed, "-o", report)
    assert "</script>港口" not in report.read_text()
    run("--graph", doc, "-o", report)
    page = report.read_text()
    assert page.count("</script>") == 2 and "/*DATA*/" not in page and "<script src=" not in page
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        subprocess.run(["node", Path(__file__).with_suffix(".mjs"), report, changed], timeout=60, check=True)
        assert "5 states | 7 transitions" in run("--check", changed)
        graph = json.loads(changed.read_bytes())
        assert graph["states"][-1]["name"] == "敬礼"
        assert graph["states"][-1]["clip"] == "Salute"
        assert graph["states"][-1]["speed"] == 1.35
        assert graph["transitions"][-1]["from"] == "敬礼" and graph["transitions"][-1]["fade"] == 0.24


check({"machine": motion})
