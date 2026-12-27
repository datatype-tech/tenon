"""Dependency sites, missing files, nested glTF paths, reports, and static-only code scanning."""
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
from common import EXE, check


def assets(root):
    (root / "bid.mod").touch()
    (root / "main.bid").write_text('var a="/Scene.tnm"; // "free.png"\n')
    (root / "tenon.assets").write_text("game/fonts/DejaVuSans-Bold.ttf\n")
    (root / "tenon.web.css").write_text('@font-face{src:url("{{TENON_ASSET:A.ttf}}")}')
    assets = root / "assets"
    model = assets / "models"
    model.mkdir(parents=True)
    (assets / "A.ttf").touch()
    (assets / "free.png").touch()
    (assets / "X<script>globalThis.injected=true").touch()
    (assets / "Scene.tnm").write_text("""level Scene {
        # 街灯
        entity Post { type=model; src="models/Model.gltf"; }
        entity Roof { type=model; src="models/Roof.glb"; }
        entity Paint { type=material; }
        entity Bulb { type=sphere; material=Paint; }
    }""")
    (model / "bin.bin").touch()
    image = model / "t a.png"
    ref = {"images": [{"uri": "t%20a.png"}, {"uri": "data:image/png;base64,dGVzdA=="}],
           "buffers": [{"uri": "bin.bin"}]}
    mesh = model / "Model.gltf"
    mesh.write_text(json.dumps(ref))
    glb = model / "Roof.glb"
    body = json.dumps({"images": [{"uri": "t%20a.png"}]}).encode()
    body += b" " * (-len(body) % 4)
    glb.write_bytes(struct.pack("<4sIII4s", b"glTF", 2, 20+len(body), len(body), b"JSON") + body)
    report = root / "audit.html"

    def scan(*args, code=0):
        p = subprocess.run([EXE, "assets", root, "--json", "--strict", *args],
                           capture_output=True, text=True, timeout=30)
        assert p.returncode == code, (p.args, p.stderr, p.stdout[:650])
        return json.loads(p.stdout)

    graph = scan("--why", "assets/models/t a.png", code=1)
    assert len(graph["issues"]) == 2
    assert all("t a.png" in row["detail"] for row in graph["issues"])
    assert {e["from"] for e in graph["why"]} == {
        "main.bid", "assets/Scene.tnm", "assets/models/Model.gltf", "assets/models/Roof.glb"}
    image.touch()
    graph = scan("-o", report)
    assert not graph["issues"] and any(n["id"] == "assets/free.png" and n["unreferenced"] for n in graph["nodes"])
    assert not any(n.get("unreferenced") for n in graph["nodes"] if n["id"] == "assets/A.ttf")
    assert any(e["line"] == 3 and e["entity"] == "Post" for e in graph["edges"])
    assert any(e.get("target") == "Paint" for e in graph["edges"])
    assert b'"id":"assets/X<' not in report.read_bytes()
    if (shutil.which(os.environ.get("CHROME", "google-chrome")) and shutil.which("node") and subprocess.run(
            ["node", "-e", "process.exit(typeof WebSocket==='function'?0:1)"]).returncode == 0):
        subprocess.run(["node", Path(__file__).with_suffix(".mjs"), report], check=True, timeout=60)
    mesh.write_text(json.dumps({"images": [{"uri": "../../../outside.png"}, {"uri": "https://example.invalid"}]}))
    glb.write_bytes(b"corrupt")
    assert len(scan(code=1)["issues"]) == 3
    mesh.write_text(json.dumps(ref))
    glb.unlink()
    image.unlink()
    image.symlink_to(root / "main.bid")
    assert len(scan(code=1)["issues"]) == 2


check({"asset_graph": assets})
