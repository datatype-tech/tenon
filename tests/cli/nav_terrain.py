"""Cross-check the local heightfield tool with a labelled island and analytical ramps."""

import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile


cli = Path(sys.argv[1]).resolve()
sdk = Path(__file__).resolve().parents[2]
island = sdk / "samples/library/landscape/Beacon.terrain.json"
route = dict(start=[9.1875, 19.3125], end=[-6.1875, -11.4375])


def query(file, expect=0, **options):
    request.write_text(json.dumps(options), encoding="utf8")
    run = subprocess.run([cli, "navmesh", file, "--query", request], capture_output=True, timeout=25)
    assert run.returncode == expect, (options, run.stderr[-250:])
    if expect:
        assert b"Tenon" in run.stderr and not run.stdout
        return None
    return json.loads(run.stdout)


with tempfile.TemporaryDirectory(prefix="tenon-navigation-") as tmp:
    root = Path(tmp)
    request = root / "route.json"
    before = island.read_bytes()
    result = query(island, **route)
    assert island.read_bytes() == before
    assert result["status"] == "found" and len(result["route"]) == 110
    assert result["obstacles"] == 54 and result["walkable"].count("1") == 2301
    assert result["cost"] == 1298 and math.isclose(result["distance"], 51.02320484)
    assert result["route"][0] == 14808 and result["route"][-1] == 4271
    assert query(island, **route, radius=40)["status"] == "blocked"
    assert query(island, **route, heightfield=True) == result
    mask = query(island)
    assert mask["walkable"] == result["walkable"] and mask["status"] == "idle"
    assert mask["route"] == [] and mask["cost"] == mask["distance"] == -1

    file = root / "石坡.terrain.json"
    row = "".join(f"{32768 + 2048 * i:04x}" for i in range(9))
    data = dict(version=1, cells=8, span=8, relief=8, heights=[row] * 9)
    file.write_text(json.dumps(data))
    across = dict(start=[-4, 0], end=[4, 0], radius=0)
    ramp = query(file, **across, slope=27)
    assert ramp["route"] == list(range(32, 40)) and ramp["cost"] == 70
    assert math.isclose(ramp["distance"], math.hypot(7, 3.5))
    assert query(file, **across, slope=26)["status"] == "blocked"
    here = query(file, start=[1.2, 1.4], end=[1.5, 1.6])
    assert here["route"] == [45] and here["distance"] == here["cost"] == 0
    assert query(file, **across, height=1.1)["walkable"] == "1" * 64
    for invalid in (dict(start=[1, 2]), dict(end=[2, 2]), dict(start=[1], end=[0, 0]),
                    dict(start=[0, 0], end=[4.01, 0]), dict(start="A", end=[0, 0]),
                    dict(radius=-1), dict(height=0), dict(slope=86), dict(slope="30"),
                    dict(heightfield=False), dict(radius=True), dict(unknown=1)):
        query(file, 2, **invalid)
    file.write_text('{"cells":8}')
    query(file, 2)
