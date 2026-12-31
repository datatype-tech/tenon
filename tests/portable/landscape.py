"""Compare the runtime, authoring tools and isolated navigation worker on one island."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "editor/navigation"))
import pack


def main(app, node):
    """Keep all intermediate paths independent of the source and build trees."""
    level = ROOT / "samples/levels/Beacon.tnm"
    asset = ROOT / "samples/library/landscape/Beacon.terrain.json"
    with tempfile.TemporaryDirectory(prefix="tenon-shore-") as tmp:
        dest = Path(tmp)
        mesh = dest / "Coast.tnav"
        subprocess.run([app, "navmesh", level, "--floor", "Island", "--cell", "0.5",
                        "--radius", "0.125", "--height", "1.9", "--slope", "46", "-o", mesh],
                       check=True, timeout=45)
        sample = subprocess.check_output([app, "terrain", asset, "--sample", "0", "0", "--json"],
                                         timeout=30)
        (dest / "sample.json").write_bytes(sample)
        query = dest / "point.json"
        cases = []
        for end, status in [([9, .3839111328125, 19.5], "found"), ([22, 0, 0], "blocked")]:
            params = dict(start=[-7.875, .173797607421875, -12], end=end, snap=.02)
            query.write_text(json.dumps(params))
            result = json.loads(subprocess.check_output([app, "navmesh", mesh, "--query", query],
                                                        timeout=30))
            assert result["status"] == status, result
            cases.append([params, result])
        (dest / "routes.json").write_text(json.dumps(cases))
        (dest / "solver.b64").write_text(pack.solver(app))
        subprocess.run([node, Path(__file__).with_suffix(".mjs"), dest, level, asset, app],
                       check=True, timeout=90)


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), sys.argv[2])
