"""Compare generated multi-floor routes with the analytic slope, including uneven seams."""
import itertools
import json
import math
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from common import EXE, ROOT

LOW = "entity Low { type=plane; pos=-4,0,0; size=4,1,9; }"
RAMP = "entity Ramp { type=plane; pos=0,1.5,0; size=5,1,3; rot=0,0,36.86989764584402; }"
HIGH = "entity High { type=plane; pos=4,3,0; size=4,1,8; }"
FLOORS = LOW + RAMP + HIGH


def run(*args, code=0):
    task = subprocess.run([EXE, "navmesh", *args], text=True, capture_output=True, timeout=20)
    assert task.returncode == code, (args, task.stdout, task.stderr)
    return task.stdout + task.stderr


def generate(body=FLOORS, floors="Low,Ramp,High", *, cell=.2, radius=.3, height=1.8, angle=40,
             space="xyz", failure=None):
    level.write_text("level Walk { " + body + " }")
    mesh.unlink(missing_ok=True)
    log = run(level, "--floor", floors, "--slope", str(angle), "--space", space, "--cell", str(cell),
              "--height", str(height), "--radius", str(radius), "-o", mesh, code=2 if failure else 0)
    if failure:
        assert failure in log and not mesh.exists(), log
        return
    return json.loads(mesh.read_bytes())


def path(a=(-4, 0, 0), b=(4, 3, 0)):
    query.write_text(json.dumps({"start": a, "end": b, "snap": 1e-5}))
    return json.loads(run(mesh, "--query", query))


def traverse(a=(-4, 0, 0), b=(4, 3, 0), expected=9):
    for source, goal in ((a, b), (b, a)):
        route = path(source, goal)
        assert route["status"] == "found" and all(k == -1 for k in route["links"]), route
        assert math.isclose(route["distance"], expected, abs_tol=1e-7), route


with TemporaryDirectory(prefix="tenon-nav-layers-") as tmp:
    folder = Path(tmp)
    level, mesh, query = (folder / name for name in ("Walk.tnm", "Walk.tnav", "Test.json"))
    run(ROOT / "samples/levels/Terraces.tnm", "--floor", "Lower,Ramp,Upper",
        "--slope", "42", "--cell", "0.15", "-o", mesh)
    traverse()
    split = False
    for i, names in enumerate(itertools.permutations(("Low", "Ramp", "High"))):
        data = generate(floors=",".join(names), cell=[.091, .13, .175, .2, .25, .4][i])
        split |= any(len(face) == 3 for face in data["faces"])
        traverse()
        assert math.isclose(path()["points"][1][0], -2)
    assert split
    generate(radius=0)
    traverse()
    generate(radius=1.6)
    assert path()["status"] == "blocked"
    generate(angle=36.8, failure="slope")
    generate(angle=86, failure="slope")
    generate(space="xz", failure="xyz")
    generate(floors="Low,Low", failure="duplicate floor")
    generate(floors="Low,Unknown", failure="missing floor")
    generate(floors="Low,,High", failure="floor")
    generate(cell=.02, failure="65536")
    generate(LOW + LOW.replace("Low", "Same"), "Low,Same", failure="overlapping")
    generate(LOW + "entity Other { type=plane; pos=-4,0,0; size=2,1,2; }", "Low,Other",
             failure="overlapping")
    generate(RAMP + "entity Flat { type=plane; pos=0,1.5,0; size=7,1,2; }", "Ramp,Flat",
             failure="overlapping")
    generate(FLOORS.replace("4,3,0", "4,3.1,0"))
    assert path(b=(4, 3.1, 0))["status"] == "blocked"
    generate(FLOORS.replace("4,3,0", "4,3,5.5"))
    assert path(b=(4, 3, 5.5))["status"] == "blocked"
    # A shallow beam blocks the standing agent, but a shorter one fits on the ramp.
    beam = "entity Beam { type=box; pos=0,3.3,0; size=0.2,0.4,4; }"
    generate(FLOORS + beam)
    assert path()["status"] == "blocked"
    generate(FLOORS + beam, height=.8)
    traverse()
    # A bridge is walkable at its own height and a ceiling on the lower level.
    bridge = "entity Bridge { type=plane; pos=-4,1.7,0; size=5,1,1.5; }"
    generate(LOW + bridge, "Low,Bridge")
    assert path((-4, 0, 3), (-4, 0, -3))["status"] == "blocked"
    traverse((-5, 1.7, 0), (-3, 1.7, 0), 2)
    generate(LOW + bridge, "Low,Bridge", height=1.6)
    traverse((-4, 0, 3), (-4, 0, -3), 6)
    for tilt in (0, 30, 75, -133):
        for mirror in (-1, 1):
            parent = f"entity Group {{ pos=16,5,-7; rot=0,{tilt},0; size={mirror},1,1; "
            generate(parent + FLOORS + "}")
            x, z = 4 * mirror * math.cos(math.radians(tilt)), -4 * mirror * math.sin(math.radians(tilt))
            traverse((16-x, 5, -7-z), (16+x, 8, -7+z))
    generate(RAMP, "Ramp")
    traverse((-1, .75, 0), (1, 2.25, 0), 2.5)
    assert path((-1, .5, 0), (1, 2.25, 0))["source"] == -1
    assert not list(folder.glob("*.new"))
