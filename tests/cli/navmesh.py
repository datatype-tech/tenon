import json
import math
import subprocess
from common import EXE, ROOT, check
from assets import glb, mesh


def bake(root):
    src, output = root / "Walkable.glb", root / "广场.tnav"

    def execute(src, *args, code=0):
        result = subprocess.run([EXE, "navmesh", src, *args], capture_output=True, text=True, timeout=60)
        assert result.returncode == code, (result.returncode, result.stdout, result.stderr)
        return result.stdout + result.stderr

    def run(*args,code=0):
        return execute(src,*args,code=code)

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

    movable(query, request, run)
    obstacles(root, execute)


def movable(query, request, run):
    """Exercise both shapes, overlapping closures and malformed temporary queries."""
    def route(*rows, code=0):
        return query(start=[1,3], end=[5,3], obstacles=rows, code=code)

    box = dict(shape="box", center=[3,0.5,1], size=[0.6,1,0.4], yaw=-15, padding=0.1, standing=1.7)
    cylinder = dict(shape="cylinder", center=[3,0.5,5], radius=0.3, height=1)
    result = route(box)
    assert result["tested"] == 8 and result["obstructed"] == [1] and result["cells"] == [3,5,6,7,4]
    assert route(cylinder)["cells"] == [3,0,1,2,4]
    both = route(box, cylinder, box)
    assert both["status"] == "blocked" and both["obstructed"] == [1,6] and both["tested"] == 24
    assert route(dict(box, center=[1,1,3]))["source"] == -1
    assert route(dict(cylinder, center=[3,2.3,5]))["obstructed"] == []
    assert route(dict(cylinder, center=[3,2.299999,5]))["obstructed"] == [6]
    assert route()["tested"] == 0 and route(*[box]*64)["obstructed"] == [1]
    assert "obstructed" not in query(start=[1,3], end=[5,3])
    for bad in (None, {}, [], dict(box, yaw="15"), dict(box, radius=1), dict(box, center=[0,0]),
                dict(box, shape="wall"), dict(box, size=[1,-1,1]), dict(box, padding=-0.3),
                dict(cylinder, yaw=0), dict(cylinder, radius=0), dict(cylinder, height=None),
                dict(cylinder, standing=0), dict(cylinder, center=[1e7,0,0])):
        assert "invalid obstacle" in route(box, bad, code=2)
    assert "invalid obstacle" in route(*[box]*65, code=2)
    assert "invalid obstacle" in query(start=[1,3], end=[5,3], obstacles={}, code=2)
    request.write_text(json.dumps(dict(start=[1,3], end=[5,3], obstacles=[box])).replace('"yaw":', '"yaw":1,"yaw":'))
    assert "invalid obstacle" in run("--query", request, code=2)


def obstacles(root, run):
    level = root / "Lab.tnm"
    grid = root / "Loft.tnav"
    request = root / "Path.json"

    def generate(body, *options, floor="type=plane; size=12,1,8;", code=0):
        if grid.exists():
            grid.unlink()
        level.write_text("level Lab { entity Base { " + floor + " }\n" + body + "\n}")
        output = run(level, "--floor", "Base", *options, "-o", grid, code=code)
        assert not (root / "Loft.tnav.new").exists()
        if code:
            assert not grid.exists()
            return output
        data = json.loads(grid.read_text())
        info = json.loads(run(grid, "--check"))
        assert info["cells"] == len(data["faces"]) and info["links"] == 0
        return data

    def path(x=-4, z=0, u=4, v=0, y=0):
        request.write_text(json.dumps({"start": [x,y,z], "end": [u,y,v], "snap": .01}))
        return json.loads(run(grid, "--query", request))

    clear = generate("entity D { type=box; collider=none; size=1,1,10; }")
    assert clear["version"] == 2 and len(clear["faces"]) == 1
    assert path()["distance"] == 8 and path(-5.8)["source"] == -1
    raw = grid.read_bytes()
    run(level, "--floor", "Base", "-o", grid, code=2)
    assert grid.read_bytes() == raw
    wall = "entity Arch { rot=0,90,0; entity Wall { type=box; size=4,3,0.5; pos=0,1,0; } }"
    routed = generate(wall, "--cell", "0.125")
    assert 4 < len(routed["faces"]) < 200
    trace = path()
    assert trace["status"] == "found" and trace["distance"] > 9
    assert any(abs(z)>=2.3 for x,y,z in trace["points"])
    assert path(0,1)["source"] == -1 and path(1,0)["source"] >= 0
    # Compare the entire returned polyline with the uninflated world-space wall.
    for a, b in zip(trace["points"], trace["points"][1:]):
        for i in range(101):
            x, _, z = [s+(t-s)*i/100 for s,t in zip(a,b)]
            assert math.hypot(max(0,abs(x)-.25), max(0,abs(z)-2)) >= .3-1e-8
    barrier = "entity Arch { type=box; size=1,0.4,10; pos=0,2.1,0; }"
    generate(barrier)
    assert path()["distance"] == 8
    generate(barrier, "--height", "2.0")
    assert path()["status"] == "blocked"
    gap = ("entity A { type=box; size=1,3,4; pos=0,1,2.6; }\n"
           "entity B { type=box; size=1,3,4; pos=0,1,-2.6; }")
    generate(gap, "--radius", "0.2", "--cell", "0.1")
    assert path()["distance"] == 8
    generate(gap, "--radius", "0.7", "--cell", "0.1")
    assert path()["status"] == "blocked"
    shape = "entity Pillar { type=model; src=\"unneeded.glb\"; collider=%s; collider_offset=2,0,0; collider_size=2,2,2; }"
    for kind in ("box","sphere","cylinder","capsule"):
        generate(shape % kind, "--cell", "0.1")
        assert path(2,0)["source"] == -1 and path(0,0)["source"] >= 0
        assert (path(3.16,1.16)["source"] == -1) == (kind == "box")
    rotated = "type=box; size=12,2,5; pos=10,2,10; rot=0,45,0;"
    generate("", floor=rotated)
    assert path(7,13,13,7,3)["status"] == "found"
    assert path(7,7,13,7,3)["source"] == -1 and path(7,13,13,7,0)["source"] == -1
    assert generate("", "--space", "xz", floor=rotated)["version"] == 1
    assert path(7,13,13,7)["status"] == "found"
    assert "no walkable" in generate("entity Solid {type=box;size=30,4,30;}", code=2)
    assert "horizontal" in generate("", floor=rotated.replace("0,45", "8,45"), code=2)
    for opts in (["--radius","-1"],["--radius","8"],["--cell","0.01"],["--cell","a"],
                 ["--height","0"],["--space","bad"],["--floor","Base"]):
        generate("", *opts, code=2)
    assert "collider" in generate(shape % "missing", code=2)
    assert "collider_size" in generate((shape % "box").replace("2,2,2", "0,1,1"), code=2)
    assert "floor" in generate("", floor="type=sphere;", code=2)


check({"navmesh": bake})
