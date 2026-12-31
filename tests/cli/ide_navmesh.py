"""Use the editor on an unsaved level and re-open the resulting mesh in Bid."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from common import EXE, ROOT
from ide_host import live


def check():
    node, chrome = sys.argv[2:]
    with tempfile.TemporaryDirectory(prefix="tenon-nav-editor-") as tmp:
        root = Path(tmp) / "Studio"
        subprocess.run([EXE, "init", root, "--template", "scene"], check=True, timeout=60)
        assets = root / "assets"
        stairs = assets / "Mezzanine.tnav"
        shutil.copy(ROOT / "samples/levels/Mezzanine.tnav", stairs)
        shutil.copy(ROOT / "samples/levels/Terraces.tnm", assets)
        with live("editor", root) as request:
            endpoint = "/editor/api/navigation"
            base = (assets / "Stage.tnm").read_text()
            for params in ({"bake": "../Stage.tnm", "floor": "Floor"}, {"bake": "Stage.tnm", "floor": "-o"},
                           {"bake": "Stage.tnm", "floor": "Floor", "cell": False}):
                request(endpoint, {"query": params, "mesh": base}, status=400)
            draft = base.replace("Floor", "Plaza")
            result = request(endpoint, {"query": {"bake": "Stage.tnm", "floor": "Plaza", "space": "xz"},
                                        "mesh": draft})
            assert result["version"] == 1 and len(result["faces"]) == 290
            assert (assets / "Stage.tnm").read_text() == base
            assert not list(root.rglob("*.tnav.new"))
            env = os.environ.copy()
            env.setdefault("CHROME", chrome)
            subprocess.run([node, ROOT / "tests/portable/ide_navmesh.mjs", request.url],
                           check=True, env=env, timeout=140)
        assert stairs.read_bytes() == (ROOT / "samples/levels/Mezzanine.tnav").read_bytes()
        assert json.loads((assets / "Terraces.tnav").read_bytes())["version"] == 2
        saved = assets / "Walk.tnav"
        assert json.loads(saved.read_bytes())["links"][0]["name"] == "Express"
        subprocess.run([EXE, "navmesh", saved, "--check"], check=True, timeout=15)


if __name__ == "__main__":
    check()
