"""Exercise the player's timestamped game reference using the actual software renderer."""
from hashlib import sha256
import json
import math
from pathlib import Path
import subprocess
from zipfile import ZipFile


def replay(exe: Path, root: Path, env: dict):
    """Compare common frames, input events and the final image for all fixed slot counts."""
    for factor in range(2, 7):
        step = factor if factor in (4, 5) else 6
        folder = root / f"grid-{factor}"
        folder.mkdir()
        stride = math.ceil(15 / (31 // factor))
        draws = [*range(0, 15, stride), 15]
        keys = [0] + [(i-1)*step + j*step//factor for i in draws[1:] for j in range(1, factor+1)]
        base = [exe, "--demo", "--lang", "zh", "--headless", "--renderer", "software", "--dlss", "off", "--aa", "off",
                "--no-audio", "--rays", "native", "--width", "192", "--height", "108",
                "--stride", str(step), "--ticks", str(step*16)]

        def shoot(name, *args, code=0):
            run = subprocess.run([*base, "--capture", name+".png", "--record", name+".tnr", "--frames-zip", name+".zip",
                                  *args], env=env, cwd=folder, capture_output=True, timeout=40)
            assert run.returncode == code, (run.returncode, run.stderr[-320:], args)

        shoot("a")
        digest = sha256((folder / "a.zip").read_bytes()).hexdigest()
        shoot("b", "--frame-grid", digest+":"+",".join(map(str, keys)))
        with ZipFile(folder / "a.zip") as a, ZipFile(folder / "b.zip") as b:
            source, grid = [json.loads(z.read("review.json")) for z in (a, b)]
            assert source["demoStep"] == step and source["samplingHz"]*step == 60
            assert grid["grid"] == dict(source=digest, scale=step, spp=1, channel="game")
            assert grid["version"] == 2 and grid["rendered"] == step*15+1 and grid["samplingHz"] == 60
            assert [r["index"] for r in grid["items"]] == keys and len(keys) <= 32
            for i in draws:
                assert a.read(f"frame_{i:06d}.png") == b.read(f"frame_{i*step:06d}.png")
        for ext in (".png", ".tnr"):
            assert (folder / ("a"+ext)).read_bytes() == (folder / ("b"+ext)).read_bytes()
        if factor == 2:
            invalid = ["", "1", "0", "0,00,90", "0,1,1,90", "0,3,89", "0,121", "0,90,", ",".join(map(str, range(91)))]
            for i, bad in enumerate(invalid):
                name = f"bad{i}"
                shoot(name, "--frame-grid", digest+":"+bad, code=2)
                assert not (folder / (name+".zip")).exists()
            shoot("bad", "--frame-grid", "x"*64+":0,90", code=2)
            shoot("twice", "--frame-grid", digest+":0,90", "--frame-grid", digest+":0,90", code=2)
