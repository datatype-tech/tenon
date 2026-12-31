"""Exercise pose search from CLI preflight through moving and importing a packed database."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

import match_toes


APP = Path(sys.argv[1]).resolve()
SDK = Path(__file__).resolve().parents[2]


def run(*args, status=0):
    child = subprocess.run([APP, *args], text=True, capture_output=True, timeout=60)
    assert child.returncode == status, (args, child.returncode, child.stderr[:350], child.stdout[-350:])
    return child.stdout


def strict(root, ok=True):
    return json.loads(run("assets", root, "--strict", "--json", status=0 if ok else 1))


def write(path, doc):
    path.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")


def pose(root, model, data):
    config, frame = root / "pose.json", root / "frame.png"

    def sample(steps, ok=True):
        write(config, dict(match=data, steps=steps))
        frame.unlink(missing_ok=True)
        log = run("render", "--scene", model, "--motion-pose", config, "--headless", "--backend", "cpu",
                  "--quality", "live", "--tone", "filmic", "--width", "240", "--height", "240",
                  "-o", frame, status=0 if ok else 2)
        assert frame.exists() == ok
        if ok:
            prefix = "Tenon pose | "
            return json.loads(next(line[len(prefix):] for line in log.splitlines() if line.startswith(prefix)))

    walk = dict(dt=1/60, repeat=36, z=1.6)
    run_step = dict(dt=1/60, repeat=4, z=4.2)
    trial = sample([walk, run_step])
    assert trial["state"] == "Run" and trial["changes"] == 1 and trial["queries"] == 7
    assert 0 < trial["weight"] < 1 and trial["steps"] == 40
    assert trial["rows"] == trial["tested"] + trial["skipped"] == 111
    assert trial["columns"] == 42 and len(trial["nodes"]) >= len(data["bones"])
    assert abs(trial["travel"][1]-1.24) < 1e-5
    assert len(trial["trajectory"]) == len(trial["goal"]) == 3
    for a, b in zip(trial["goal"], trial["trajectory"]):
        assert max(abs(x-y) for x, y in zip(a, b)) < 1e-9
    assert trial == sample([walk, run_step])
    idle = dict(dt=1/60, repeat=40, surface=dict(id=2, slopeX=0.08, height=0.025, x=0.045, turn=4))
    support = sample([idle])["plant"]
    assert all(f["locked"] and f["surface"] == 2 and f["normal"][0] < -0.075 for f in support["feet"])
    assert support["after"] < 0.0001 < support["before"]
    gap = sample([idle, dict(dt=1/60, surface=dict(id=-1))])["plant"]
    assert all(not f["locked"] and f["surface"] == -1 for f in gap["feet"])
    heights = [0, 0.06, 0.06, 0, 0]
    edge = dict(dt=1/60, repeat=25, surface=dict(id=4, heights=heights))
    sample([edge], False)
    data["plant"]["sole"] = dict(width=0.105)
    for foot in sample([edge])["plant"]["feet"]:
        assert foot["locked"] and foot["surface"] == 4
        assert [p[3] for p in foot["probes"]] == heights
        assert all(abs(y-h) < 1e-5 for x, y, z, h in foot["probes"][1:])
        assert foot["probes"][0][1] > 0
    edge["surface"]["heights"] = [-2]*5
    assert all(f["surface"] == -1 and not f["locked"] for f in sample([edge])["plant"]["feet"])
    for bad in [None, [], [0]*4, [0, 0, 0, 0, True], [-1]*5, [0.51]*5]:
        sample([dict(dt=1/60, surface=dict(id=4, heights=bad))], False)
    sample([dict(dt=1/60, surface=dict(id=4, heights=heights, slopeZ=0))], False)
    rim = [[-.045, -.065], [-.055, .13], [-.03, .17], [.03, .17], [.055, .13], [.045, -.065]]
    data["plant"]["sole"] = {"points": rim}
    sample([edge], False)
    edge["surface"]["heights"] = [.11*x + .25*z for x, z in rim]
    for foot in sample([edge])["plant"]["feet"]:
        assert foot["locked"] and len(foot["probes"]) == len(rim)
        for (_, y, _, height), h in zip(foot["probes"], edge["surface"]["heights"]):
            assert height == h and abs(y-h) < 1e-5
    edge["surface"]["heights"] = [-2]*6
    assert all(f["surface"] == -1 and not f["locked"] for f in sample([edge])["plant"]["feet"])
    for points in [None, [], rim[:2], [[0, 0], [0, .01], [0, .02]], rim*3, rim+[rim[0]],
                   rim+[[0, .51]], rim+[[None, .1]], rim+[[0, False]], rim+[[.01]]]:
        data["plant"]["sole"] = {"points": points}
        sample([walk], False)
    for bad in [{"toe": 0}, {"heel": 1}, {"width": True}, {"axis": 1}, {"points": rim, "width": .1}]:
        data["plant"]["sole"] = bad
        sample([walk], False)
    del data["plant"]["sole"]
    match_toes.exercise(data, sample)
    for bad in [3, dict(id=0), dict(id=1.5), dict(height=1), dict(x=-30), dict(slopeZ=True), dict(axis=2)]:
        sample([dict(dt=1/60, surface=bad)], False)
    for steps in ([], [dict(dt=-1)], [dict(dt=1, repeat=361)], [dict(dt=0, turn=2000)],
                  [dict(dt=1, extra=1)], [dict(dt=1, repeat=1.2)]):
        sample(steps, False)


def project(folder):
    (folder / "assets").mkdir(parents=True)
    (folder / "main.bid").touch()
    (folder / "bid.mod").touch()
    return folder / "assets"


def libraries(base, here, actor, moved, data):
    """Move both ends of the link, pack, unpack, and recompute the merged index."""
    extra = here / "assets" / "Sprint.match.json"
    secondary = {**data, "model": "角色.glb", "rate": 16, "clips": [{"clip": "Run", "velocity": [0, 7.2]}]}
    write(extra, secondary)
    primary = {**data, "libraries": [{"name": "冲刺", "source": "../Sprint.match.json"}]}
    write(moved, primary)
    report = run("motion", actor, "--check-match", moved)
    assert "4 clips" in report and "2 libraries" in report, report
    assert any(e["field"] == "library" and e["to"] == "assets/Sprint.match.json" for e in strict(here)["edges"])
    run("assets", here, "--move", "assets/Sprint.match.json", "assets/路/快跑.match.json")
    primary = json.loads(moved.read_text())
    assert primary["libraries"][0]["source"] == "快跑.match.json"
    run("assets", here, "--move", "assets/路/Locomotion.match.json", "assets/Motion.match.json")
    master = here / "assets/Motion.match.json"
    assert json.loads(master.read_text())["libraries"][0]["source"] == "路/快跑.match.json"
    assert json.loads(run("preflight", here, "--json"))["ok"]
    archive = base / "Libraries.zip"
    run("assets", here, "--pack", "assets/Motion.match.json", "-o", archive)
    with ZipFile(archive) as package:
        assert sum(n.endswith(".match.json") for n in package.namelist()) == 2
    dest = project(base / "Linked")
    run("assets", dest.parent, "--unpack", archive, "--namespace", "Actors")
    strict(dest.parent)
    assert "2 libraries" in run("motion", next(dest.rglob("*.glb")), "--check-match", next(dest.rglob("Motion.match.json")))
    run("assets", here, "--move", "assets/Motion.match.json", "assets/路/Locomotion.match.json")
    extra = moved.with_name("快跑.match.json")
    child = json.loads(extra.read_text())
    for changes in ({"model": "other.glb"}, {"libraries": [{"name": "cycle", "source": moved.name}]}):
        write(extra, {**child, **changes})
        assert not json.loads(run("preflight", here, "--json", status=2))["ok"]
        assert strict(here, False)["issues"]
    write(extra, child)
    for ref in ("missing.match.json", "../../outside.match.json", moved.name):
        write(moved, {**primary, "libraries": [{"name": "bad", "source": ref}]})
        assert not json.loads(run("preflight", here, "--json", status=2))["ok"]
        assert strict(here, False)["issues"]
    write(moved, data)
    print("Cross-library search, both asset relocations, import and rejected cycles OK")


with tempfile.TemporaryDirectory(prefix="tenon-match-") as folder:
    base = Path(folder)
    here = base / "Match"
    assets = project(here)
    actor = assets / "Courier.glb"
    file = assets / "Courier.match.json"
    shutil.copyfile(SDK / "samples/library/characters/Courier_L2.glb", actor)
    shutil.copyfile(SDK / "templates/motion/Courier.match.json", file)
    data = json.loads(file.read_text())
    assert "3 clips | 111 poses | 42 features" in run("motion", actor, "--check-match", file)
    assert "assets/Courier.match.json" in run("preflight", here, "--json")
    assert any(e["field"] == "match" for e in strict(here)["edges"])
    pose(here, actor, data)
    (assets / "路").mkdir()
    run("assets", here, "--move", "assets/Courier.match.json", "assets/路/Locomotion.match.json")
    run("assets", here, "--move", "assets/Courier.glb", "assets/角色.glb")
    moved = assets / "路/Locomotion.match.json"
    assert json.loads(moved.read_text())["model"] == "../角色.glb"
    strict(here)
    pack = base / "Motion.zip"
    run("assets", here, "--pack", "assets/路/Locomotion.match.json", "-o", pack)
    with ZipFile(pack) as archive:
        assert sum(name.endswith(".glb") for name in archive.namelist()) == 1
    other = base / "New"
    dest = project(other)
    run("assets", other, "--unpack", pack, "--namespace", "Actors")
    strict(other)
    assert "111 poses" in run("motion", next(dest.rglob("*.glb")), "--check-match",
                              next(dest.rglob("*.match.json")))
    data["model"] = "../角色.glb"
    libraries(base, here, assets / "角色.glb", moved, data)
    write(moved, {**data, "bones": ["Unknown"]})
    assert "Unknown" in str(strict(here, False)["issues"])
    for patch in (dict(model="../../outside.glb"), dict(clips=[]), dict(rate=0),
                  dict(samples=[1, 1]), dict(weights=dict(pose=-1))):
        write(moved, {**data, **patch})
        assert not json.loads(run("preflight", here, "--json", status=2))["ok"]
        assert strict(here, False)["issues"]
    print("Indexed motion assets, reproducible poses and relocation OK")
