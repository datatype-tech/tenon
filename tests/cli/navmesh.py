import json
import math
import subprocess
from common import EXE, check
from assets import glb, mesh


def bake(root):
    src, output = root / "Walkable.glb", root / "广场.tnav"

    def run(*args, code=0):
        result = subprocess.run([EXE, "navmesh", src, *args], capture_output=True, text=True, timeout=60)
        assert result.returncode == code, (result.returncode, result.stdout, result.stderr)
        return result.stdout + result.stderr

    data, raw = mesh()
    src.write_bytes(glb(data, raw))
    assert "2 triangles" in run("--list")
    assert "navigation mesh" in run("-o", output, code=2)
    assert not output.exists() and not (root / "广场.tnav.new").exists()
    data["nodes"][0]["rotation"] = [math.sqrt(0.5), 0, 0, math.sqrt(0.5)]
    src.write_bytes(glb(data, raw))
    assert "2 walkable triangles" in run("--part", "0", "-o", output)
    payload = json.loads(output.read_bytes())
    assert payload["version"] == 1 and len(payload["points"]) == 4
    assert {(round(x, 4), round(z, 4)) for x, z in payload["points"]} == {
        (0, -0.5), (1, -0.5), (0, 0.5), (1, 0.5)}
    assert len(set(payload["faces"][0]) & set(payload["faces"][1])) == 2
    run("-o", output, code=2)
    assert payload == json.loads(output.read_bytes())
    run("-o", root / "wrong.tvg", code=2)
    run("--part", "4", "-o", root / "bad.tnav", code=2)


check({"navmesh": bake})
