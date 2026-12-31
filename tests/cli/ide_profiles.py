"""Confirm English and Chinese editor sessions save the same native resources."""

import json
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]


def load(exe, folder):
    def run(*args):
        return subprocess.check_output([exe, *args], cwd=folder, text=True)

    shutil.copyfile(ROOT / "samples/library/characters/Courier.glb", folder / "Courier.glb")
    for name in ("Balance", "Courier"):
        run("motion", "Courier.glb", "--check-rig", name + ".rig.json")
    run("motion", "Courier.glb", "--check-match", "Courier.match.json")
    for name in ("Courier", "Gantry"):
        json.loads(run("physics", name + ".physics.json", "--backend", "shared", "--frames", "2", "--json"))
    json.loads(run("effects", "Arc.tnfx", "--time", "0.5", "--frames", "1", "--json"))
    json.loads(run("terrain", "Beacon.terrain.json", "--sample", "0", "0", "--json"))
    run("render", "--headless", "--backend", "cpu", "--scene", ROOT / "samples/meridian/assets/Atrium.tnm",
        "--timeline", "Atrium.film.json", "--time", "0.25", "--width", "240", "--height", "135",
        "--spp", "1", "-o", "Preview.png")
    assert (folder / "Preview.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n")


def check(exe, node):
    with TemporaryDirectory(prefix="Tenon-profiles-") as temp:
        zh, en = (Path(temp) / lang for lang in ("zh", "en"))
        for dest in (zh, en):
            subprocess.run([node, ROOT / "tests/portable/language_profiles.mjs", dest.name, dest], check=True)
        files = {entry.name: entry.read_bytes() for entry in zh.iterdir()}
        assert files and files == {entry.name: entry.read_bytes() for entry in en.iterdir()}
        load(exe, en)
        print(f"{len(files)} bilingual resource pairs identical, native import and render OK")


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve(), sys.argv[2])
