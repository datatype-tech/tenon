"""Check the physical assembly ABI, deformation, asset moves and strict audits."""
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile

app = Path(sys.argv[1]).resolve()
sdk = Path(__file__).resolve().parents[2]


def run(*args, status=0):
    result = subprocess.run([app, *map(str, args)], capture_output=True, text=True, timeout=75)
    assert result.returncode == status and "Traceback" not in result.stderr, (
        args, result.returncode, result.stderr[:480], result.stdout[-260:])
    return result.stdout


def sample(asset, *args):
    return json.loads(run("physics", asset, *args, "--json"))


def check(folder, valid=True):
    report = run("assets", folder, "--strict", "--json", status=0 if valid else 1)
    return json.loads(report)


def gantry(folder):
    asset = sdk / "samples/library/physics/Gantry.physics.json"
    for name, backend in [("shared", 1), ("jolt", 2)]:
        result = sample(asset, "--backend", name, "--frames", 121)
        assert result["backend"] == backend and result["version"] == 1
        frames = result["frames"]
        assert [f["tick"] for f in frames] == list(range(0, 721, 6))
        for row in frames:
            assert len(row["bodies"]) == 56 and len(row["joints"]) == 12
            assert all(math.isfinite(x) for x in row["bodies"] + row["joints"])
            assert row["joints"][3::4] == [-1, -1, -1]
        assert abs(frames[-1]["joints"][0] - 3.65) < .04
        assert all(-4.05 <= frames[-1]["bodies"][i * 7] < 3.9 for i in (5, 6))
    assert sample(asset, "--frames", 181, "--time", .01)["frames"][-1]["tick"] == 1
    assert len(sample(asset, "--time", 0, "--frames", 3)["frames"]) == 1
    for args in (["--frames", 182], ["--frames", 0.5], ["--impulse", "Load", 1],
                 ["--impulse", "Floor", 1, 0, 0], ["--impulse", "Load", 1, -10001, 0],
                 ["--time", -1], ["--time", "hello"], ["--backend", "other"],
                 ["--frames", 10, "--frames", 21], ["--json", "--json"]):
        run("physics", asset, *args, status=2)
    doc = json.loads(asset.read_bytes())
    doc["joints"][2]["breakForce"] = 2
    temp = folder / "Threshold.physics.json"
    temp.write_text(json.dumps(doc))
    snaps = sample(temp, "--frames", 7, "--impulse", "Load", 10, 8, 0)["frames"]
    assert snaps[0]["joints"][11] == -1
    assert 0 < snaps[-1]["joints"][11] <= 120 and snaps[-1]["joints"][10] > 2
    for field, value in (("min", 1), ("axis", [0, 0, 0]), ("type", "motor"),
                         ("b", "Rail"), ("pivot", None), ("drive", {"target": 0, "limit": 0})):
        broken = json.loads(asset.read_bytes())
        broken["joints"][0][field] = value
        temp.write_text(json.dumps(broken))
        run("physics", temp, status=2)
    temp.write_text('{"version":1,"version":1,"bodies":[{"id":"a"}]}')
    run("physics", temp, status=2)


def model(folder):
    project = folder / "Project"
    run("init", project, "--template", "motion")
    assets = project / "assets"
    mesh = assets / "Courier.glb"
    source = assets / "Courier.physics.json"
    doc = json.loads(source.read_bytes())
    for mode in ("shared", "jolt"):
        assert "14 joints" in run("physics", source, "--backend", mode, "--check-model", mesh)
    assert "assets/Courier.physics.json" in run("preflight", project, "--json")
    assert any(e["field"] == "physics" for e in check(project)["edges"])
    pose = folder / "pose.json"
    output = folder / "pose.png"
    render = ["render", "--scene", mesh, "--width", 192, "--height", 192, "--quality", "live",
              "--backend", "cpu", "--headless", "--motion-pose", pose, "-o", output]
    results = []
    for t in (0, .32):
        pose.write_text(json.dumps({"physics": doc, "time": t}))
        assert '"mapped":15' in run(*render).replace(" ", "")
        results.append(output.read_bytes())
    assert results[0] != results[1]
    frame = sample(source, "--time", .32)["frames"][0]
    pose.write_text(json.dumps({"physics": doc, "poses": frame["bodies"], "time": .32}))
    run(*render)
    assert results[1] == output.read_bytes()
    (assets / "角色").mkdir()
    moved = assets / "角色/Tumble.physics.json"
    move = ("assets", project, "--move", "assets/Courier.physics.json", "assets/角色/Tumble.physics.json")
    run(*move, status=1)
    assert source.is_file() and not moved.exists()
    run(*move, "--rewrite-literals")
    assert '"/角色/Tumble.physics.json"' in (project / "game.bid").read_text(encoding="utf-8")
    data = json.loads(moved.read_bytes())
    assert data["model"] == "../Courier.glb"
    archive = folder / "Fall.zip"
    run("assets", project, "--pack", "assets/角色/Tumble.physics.json", "-o", archive)
    with ZipFile(archive) as pack:
        assert sum(n.endswith(".glb") for n in pack.namelist()) == 1
    other = folder / "Another"
    run("init", other, "--template", "scene")
    run("assets", other, "--unpack", archive, "--namespace", "Actors")
    imported = next(other.rglob("Tumble.physics.json"))
    assert (imported.parent / json.loads(imported.read_bytes())["model"]).is_file()
    check(other)
    bad = json.loads(moved.read_bytes())
    bad["bodies"][1]["bone"] = "Missing"
    moved.write_text(json.dumps(bad))
    assert "Missing" in str(check(project, False)["issues"])
    moved.write_text(json.dumps({**data, "model": "../../Courier.glb"}))
    assert not json.loads(run("preflight", project, "--json", status=2))["ok"]
    assert check(project, False)["issues"]


with tempfile.TemporaryDirectory(prefix="tenon-physical-assets-") as name:
    parent = Path(name)
    gantry(parent)
    model(parent)
    print("Physics rigs, native previews, strict checks, solver options, moves and packs OK")
