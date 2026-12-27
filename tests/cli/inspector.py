"""Round-trip the self-contained inspector independently of the engine."""
import base64
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
import zlib

from common import check, pfm, run


def parse(path):
    page = path.read_text()
    assert page.endswith("</body></html>\n") and "@viewer_" not in page
    assert '<script src=' not in page and "default-src 'none'" in page
    pieces = re.findall(r'<script [^>]*id="(\w+)"[^>]*>(.*?)</script>', page, re.S)
    fields = dict(pieces)
    assert len(pieces) == 4 and page.count("</script>") == 5
    return (json.loads(fields["snapshot"]), json.loads(fields["timings"]),
            base64.b64decode(fields["beauty"]), zlib.decompress(base64.b64decode(fields["layers"])))


def inspector(root):
    file = root / "帧 检查.html"
    image = root / "color.png"
    time = root / "trace.json"
    aov = root / "layers"
    options = ("--width", 320, "--height", 180, "--frames", 3, "--spp", 1, "--bounces", 0)
    run(*options, "--inspect", file, "--pick", "155,92", "--trace", time,
        "--aov-dir", aov, "-o", image)
    data, events, png, grid = parse(file)
    assert png == image.read_bytes()
    assert len(grid) == 20 * 320 * 180
    point = data["pick"]
    assert point["name"] == "Ball" and data["materials"] == len(data["materialTable"])
    trace = json.loads(time.read_text())["traceEvents"]
    assert events == [[item["args"]["frame"], item["name"], item["dur"]] for item in trace]
    assert {frame for frame, key, duration in events if key == "trace"} == {0, 1, 2}
    depth = pfm(aov / "depth.pfm", 320, 180, 1)
    ids = pfm(aov / "id.pfm", 320, 180, 1)
    for i, row in enumerate(struct.iter_unpack("<If8B2h", grid)):
        x, y = i % 320, i // 320
        index = x+(179-y)*320
        assert row[0] == ids[index] and row[1] == depth[index]
        if (x, y) == (155, 92):
            assert row[0] == point["objectId"] and row[1] == point["depth"]
            for a, b in zip(row[2:5], point["normal"]):
                assert abs(a*2/255-1-b) <= 1/255 + 1e-6
            assert abs(row[5]/255-point["roughness"]) < .002
    original = file.read_bytes()
    run(*options, "--inspect", file, "-o", image, expect=1)
    assert original == file.read_bytes()
    if shutil.which("google-chrome") and shutil.which("node") and subprocess.run(
            ["node", "-e", "process.exit(typeof WebSocket==='function'?0:1)"]).returncode == 0:
        subprocess.run(["node", Path(__file__).with_suffix(".mjs"), file], check=True, timeout=50)
    # Literal HTML in a TML property must survive JSON decoding but can
    # never be parsed as a tag by the local viewer.
    path = root / "Markup.tnm"
    label = "正文 </script><i>here</i>"
    path.write_text('level Markup {entity Block {type=box; label="' + label + '";}}')
    test = root / "quoted.html"
    run("--scene", path, "--quality", "live", "--aperture", .045, "--focus", 4,
        "--width", 64, "--height", 32, "--supersample", 2, "--inspect", test, "-o", image)
    meta, events, png, grid = parse(test)
    assert meta["entities"][1]["properties"]["label"] == label
    assert meta["camera"]["aperture"] == .045 and len(grid) == 128*64*20
    assert len(events) > 0 and label not in test.read_text()


def velocity(root):
    # Writing --aov-dir forces the offline renderer. Inspect packed
    # pixels directly so this exercises the real-time path as well.
    scene = root / "Velocity.tnm"
    scene.write_text("""level Velocity {
        entity Lens { type=camera; pos=0,0,5; target=0,0,0; fov=40; }
        entity Ball { type=box; pos=0.5,0,0; size=1.1,1.8,0.7; }
        entity Wall { type=box; pos=0,0,-1; size=15,10,0.2; }
    }""")

    def motion(name, quality, *args):
        report = root / (name + ".html")
        run("--scene", scene, "--quality", quality, "--frames", 2, "--width", 192, "--height", 108,
            "--spp", 1, "--bounces", 0, *args, "--inspect", report, "-o", root / (name + ".png"))
        return [value for row in struct.iter_unpack("<If8B2h", parse(report)[3]) for value in row[-2:]]

    assert not any(motion("still", "live"))
    for name, args in (("orbit", ("--orbit", 3)), ("model", ("--spin", "Ball", 15))):
        preview = motion(name, "live", *args)
        reference = motion(name + "-ref", "photo", *args)
        assert max(map(abs, reference)) > 16
        assert max(abs(a-b) for a, b in zip(preview, reference)) <= 1


check({"inspector": inspector, "velocity": velocity})
