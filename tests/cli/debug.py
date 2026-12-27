"""Cross-check final entity selection against the actual ID and depth passes."""
import json
import math
from common import check, pfm, png, run


def debug(root):
    args = ("--scene", "studio", "--width", 320, "--height", 180, "--frames", 2,
            "--spp", 1, "--bounces", 0, "--no-denoise")
    tree, trace = root / "调试/tree.json", root / "调试/time.json"
    log = run(*args, "--pick", "155,92", "--inspect", tree, "--trace", trace,
              "--aov-dir", root / "layers", "-o", root / "plain.png")
    png(root / "plain.png", 320, 180)
    info = json.loads(tree.read_text())
    point = info["pick"]
    line = next(line for line in log.splitlines() if line.startswith("Tenon pick | "))
    assert json.loads(line.split(" | ")[1]) == point
    assert point["name"] == "Ball" and point["objectId"] > 0 and point["material"] >= 0
    assert abs(math.hypot(*point["normal"]) - 1) < .001 and point["depth"] > 0
    assert info["backend"] == "cpu" and info["lights"] and info["triangles"] > 0
    node, = [item for item in info["entities"] if item["handle"] == point["handle"]]
    assert node["objectId"] == point["objectId"] and node["name"] == point["name"]
    assert len(node["world"]) == len(node["local"]) == 12 and node["visible"]
    for layer, key in (("id", "objectId"), ("depth", "depth"), ("roughness", "roughness")):
        values = pfm(root / f"layers/{layer}.pfm", 320, 180, 1)
        assert values[(179-92)*320 + 155] == point[key]
    events = json.loads(trace.read_text())["traceEvents"]
    assert all(e["ph"] == "X" and e["ts"] >= 0 and e["dur"] >= 0 for e in events)
    assert all(a["ts"] <= b["ts"] for a, b in zip(events, events[1:]))
    assert [e["args"]["frame"] for e in events if e["name"] == "trace"] == [0, 1]
    assert {"trace", "resolve", "pose", "grade"} <= {e["name"] for e in events}

    run(*args, "-o", root / "control.png")
    assert (root / "plain.png").read_bytes() == (root / "control.png").read_bytes()
    run(*args, "--debug", "-o", root / "overlay.png")
    assert (root / "overlay.png").read_bytes() != (root / "control.png").read_bytes()
    for scale, mode in ((2, ("--supersample", 2)), (.5, ("--upscaler", "spatial", "--render-scale", .5))):
        meta = root / f"{scale}.json"
        run(*args, *mode, "--inspect", meta, "--pick", "319,179", "-o", root / "scaled.png")
        data = json.loads(meta.read_text())
        assert data["width"] == 320*scale and data["height"] == 180*scale
        assert data["pick"]["x"] == int(319.5*scale) and data["pick"]["y"] == int(179.5*scale)
    for xy in ("-1,0", "10", "0.5,0", "1,2,3", "320,100", "0,180"):
        run(*args, "--pick", xy, expect=2, directory=root)
    run(*args, "--inspect", tree, window=True, expect=2, directory=root)
    run(*args, "--inspect", tree, "--trace", tree, expect=2, directory=root)
    run(*args, "--inspect", tree, "--trace", root / "unpublished.json", expect=1, directory=root)
    assert not list(root.glob("unpublished*")) and info == json.loads(tree.read_text())

    # A centered planar quad covers the whole film. Rays exactly on the
    # shared diagonal used to fall through at (93, 6) and (34, 65).
    plane = root / "Room.tnm"
    plane.write_text("""level Room {
        entity Lens {type=camera; pos=0,0,1; target=0,0,0; fov=45;}
        entity White {type=box; size=6,6,0.04; color=1,1,1;}
    }""")
    for mode in (("--quality", "live"), ("--spp", 1, "--bounces", 0)):
        run("--scene", plane, "--width", 128, "--height", 72, *mode, "--aov-dir", root / "wall",
            "-o", root / "edge.png")
        assert set(pfm(root / "wall/id.pfm", 128, 72, 1)) == {3}
        assert max(abs(z-.98) for z in pfm(root / "wall/depth.pfm", 128, 72, 1)) < 1e-5


check({"debug": debug})
