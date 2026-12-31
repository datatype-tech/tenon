"""Exercise configuration-only checks, compile gates and multi-file diagnostics."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

from common import EXE


def invoke(*args, code=0):
    env = dict(os.environ, BID="/not-used", VK_DRIVER_FILES="/no-icd", SDL_VIDEODRIVER="invalid")
    p = subprocess.run([EXE, *args], cwd=project, text=True, env=env, capture_output=True, timeout=30)
    assert p.returncode == code, (args, p.returncode, p.stdout, p.stderr)
    return p.stdout + p.stderr


def report(expect):
    doc = json.loads(invoke("preflight", "--json", code=0 if expect else 2))
    assert doc["version"] == 1 and doc["ok"] == expect
    assert bool(doc["issues"]) != expect
    return doc


def save(key, obj):
    path = folder / f"tenon.{key}.json"
    path.write_text(json.dumps(obj, ensure_ascii=False))
    return path


with tempfile.TemporaryDirectory(prefix="tenon-preflight-") as tmp:
    project = Path(tmp) / "Game 测试"
    project.mkdir()
    assert report(False)["issues"][0]["path"] == "bid.mod"
    (project / "bid.mod").write_text("package testing 0.0.1\n")
    (project / "main.bid").write_text("Configuration checks must not compile or run this.\n")
    assert report(True)["checked"] == []
    folder = project / "assets"
    folder.mkdir()
    for name in ("graphics", "controls", "hud", "behavior", "logic"):
        save(name, {})
    errors = report(False)
    assert len(errors["issues"]) == len(errors["checked"]) == 5
    assert all(x["severity"] == "error" and x["path"] in errors["checked"] for x in errors["issues"])
    portable = (EXE.parent.parent / "lib/tenon.portable-target").is_file()
    target = "web" if portable else "all"
    for args in (["check"], ["build", "--target", "web"], ["package", "--target", target],
                 ["run", "--target", "windows"]):
        assert "tenon.logic.json" in invoke(*args, code=2)
    assert not (project / ".tenon").exists() and not (project / "build").exists()
    save("graphics", {"version": 1, "dlss": "prefer", "frame_generation": "auto", "frame_target": 165})
    save("controls", {"version": 1, "bindings": [["Q", "left"]]})
    hud = {"version": 1, "widgets": [{"id": "logo", "type": "image", "w": 45, "h": 32, "src": "logo.png"}]}
    save("hud", hud)
    save("logic", {"version": 1, "nodes": []})
    save("behavior", {"version": 1, "blackboard": {"health": 0}, "root": "Idle",
                      "inputs": {"health": "logic.hp"}, "nodes": [{"op": "wait", "id": "Idle", "ticks": 1}]})
    issues = report(False)["issues"]
    assert len(issues) == 2 and "logo.png" in issues[0]["message"] and "logic.hp" in issues[1]["message"]
    (folder / "logo.png").mkdir()
    assert len(report(False)["issues"]) == 2
    (folder / "logo.png").rmdir()
    (folder / "logo.png").write_bytes(b"existence only")
    save("logic", {"version": 1, "nodes": [{"id": "Start", "op": "event", "key": "begin", "next": "Init"},
                                          {"id": "Init", "op": "set", "key": "hp", "value": 100}]})
    assert len(report(True)["checked"]) == 5
    assert "5 files | 0 errors" in invoke("preflight", project)
    abilities = json.loads((Path(__file__).resolve().parents[1] / "ability-cases.json").read_text())
    save("abilities", json.loads((Path(__file__).resolve().parents[1] / "impact-cases.json").read_text()))
    assert len(report(True)["checked"]) == 6
    save("abilities", abilities)
    tree = {"version": 1, "blackboard": {"speed": 0}, "root": "Idle", "inputs": {"speed": "ability.attribute.Speed"},
            "nodes": [{"op": "wait", "id": "Idle", "ticks": 1}]}
    save("behavior", tree)
    assert len(report(True)["checked"]) == 6
    tree["inputs"]["speed"] = "ability.cooldown.Missing"
    save("behavior", tree)
    assert "ability.cooldown.Missing" in report(False)["issues"][0]["message"]
    tree["inputs"]["speed"] = "ability.fired.Dash"
    save("behavior", tree)
    assert len(report(True)["checked"]) == 6
    rejected = json.loads(Path(__file__).resolve().parents[1].joinpath("ability-rejections.json").read_text())
    for field, value in rejected:
        changed = json.loads(json.dumps(abilities))
        target = changed
        *prefix, leaf = field.split(".")
        for part in prefix:
            target = target[int(part) if isinstance(target, list) else part]
        target[int(leaf) if isinstance(target, list) else leaf] = value
        save("abilities", changed)
        result = report(False)
        assert any(row["path"] == "assets/tenon.abilities.json" for row in result["issues"]), (field, value)
    (folder / "tenon.abilities.json").unlink()
    assert "ability.fired.Dash" in report(False)["issues"][0]["message"]
    save("abilities", abilities)
    invoke("preflight", "--json", "--json", code=2)
    invoke("preflight", "--target", "linux", code=2)
    assert not (project / ".tenon").exists() and not (project / "build").exists()
