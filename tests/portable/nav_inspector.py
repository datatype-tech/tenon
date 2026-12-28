"""The offline tool must ship its own solver and preserve editable navigation data."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

source = Path(__file__).resolve().parents[2]
tool = Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix="tenon-route-") as temp:
    root = Path(temp)
    mesh = root / "回廊.tnav"
    page = root / "路线.html"
    query = root / "ramp.json"
    query.write_text(json.dumps(dict(start=[1,0,1], end=[1,3,1], disabled=[0])))
    original = json.loads((source / "samples/levels/Mezzanine.tnav").read_text())
    original["links"][1]["name"] = "</script><i>Drop"
    mesh.write_text(json.dumps(original))
    expected = subprocess.check_output([tool,"navmesh",mesh,"--query",query], timeout=30)
    subprocess.run([tool, "navmesh", mesh, "--route", query, "-o", page], check=True, timeout=180)
    assert b"</script><i>Drop" not in page.read_bytes()
    mesh.unlink()
    query.unlink()
    if shutil.which(os.getenv("CHROME", "google-chrome")) and shutil.which("node"):
        subprocess.run(["node", Path(__file__).with_suffix(".mjs"), page, expected.decode().strip()],
                       timeout=60, check=True)
