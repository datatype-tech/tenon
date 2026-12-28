import json
import math
import subprocess
from common import EXE, ROOT, check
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
    data["nodes"][0]["translation"][1] = 6.0
    src.write_bytes(glb(data, raw))
    upper = root / "楼上.tnav"
    run("--space", "flat", "-o", upper, code=2)
    run("--space", "xyz", "--space", "xz", "-o", upper, code=2)
    run("--part", "0", "--space", "xyz", "-o", upper)
    floors = json.loads(upper.read_bytes())
    assert floors["version"] == 2 and floors["faces"] == payload["faces"]
    assert [round(y, 4) for x, y, z in floors["points"]] == [6.0]*4
    run("-o", root / "wrong.tvg", code=2)
    run("--part", "4", "-o", root / "bad.tnav", code=2)
    src = ROOT / "samples/levels/Mezzanine.tnav"
    assert json.loads(run("--check")) == dict(cells=8, links=2, nodes=0)
    request = root / "可达性.json"

    def query(code=0, **opts):
        params = dict(start=[1, 0, 1], end=[1, 3, 1], width=1.0, snap=0.05)
        request.write_text(json.dumps({**params, **opts}))
        response = run("--query", request, code=code)
        return response if code else json.loads(response)

    lift = query()
    assert lift["points"] == [[1,0,1],[1,3,1]] and lift["links"] == [-1,0]
    assert lift["distance"] == 3 and lift["cost"] == 3.5 and lift["source"] == 0 and lift["goal"] == 6
    detour = query(disabled=[0])
    assert detour["points"][1] == [2,0,1.2] and detour["cells"] == list(range(7))
    assert query(width=1.21) == detour
    assert query(end=[1,6,1])["status"] == "blocked"
    for options in (dict(width="oops"), dict(width=-1), dict(statr=[1,0,1]), dict(end=[1,1]), dict(disabled=[9])):
        query(code=2, **options)
    src = ROOT / "samples/levels/Courtyard.tnav"
    assert query(start=[1,3],end=[5,3])["points"] == [[1,0,3],[2,0,2],[4,0,2],[5,0,3]]


check({"navmesh": bake})
