"""Validate a model graph, edit a copy offline, then rebind it in the engine."""
import json
import os
from pathlib import Path
import shutil
import subprocess

from common import EXE, ROOT, check


def motion(root):
    model = ROOT / "samples/library/characters/Courier_L2.glb"
    doc = ROOT / "samples/timelines/Courier.tnam"

    def run(*args, expect=0):
        p = subprocess.run([EXE, "motion", model, *args], text=True, capture_output=True, timeout=60)
        assert p.returncode == expect, (p.returncode, p.stdout[-600:], p.stderr)
        return p.stdout + p.stderr

    assert "4 states | 6 transitions | 2 signals" in run("--check", doc)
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
