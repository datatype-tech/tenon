"""Compare patterned albedo across live ray tracers and the offline reference."""
import json
import os
from pathlib import Path
from PIL import Image, ImageChops, ImageStat
import shutil
import subprocess
import sys
import tempfile

folder = Path(__file__).resolve().parent
sys.path.insert(0, str(folder.parent / "cli"))
from common import EXE, pfm, run as render

env = dict(os.environ, SDL_AUDIODRIVER="dummy", SDL_VIDEODRIVER="x11", LIBGL_ALWAYS_SOFTWARE="1")
W, H = 480, 192


def run(*args):
    subprocess.run(list(map(str, args)), check=True, env=env, timeout=180)


def create(root):
    project = root / "Swatches"
    run(EXE, "init", project, "--template", "scene")
    assets = project / "assets"
    Image.new("RGB", (4, 4), (0, 255, 255)).save(assets / "Tint.png")
    source = """level Stage {
    entity Lens { type=camera; pos=0,0,4; target=0,0,0; ortho=2; }
    entity Key { type=sun; direction=0.25,-0.6,-0.8; intensity=2; }
"""
    for i, kind in enumerate(["none", "tile", "wood", "stone", "strata", "moss", "wood", "wood", "stone", "strata"]):
        paint = dict(version=1, pattern=kind, color=[.08, .09, .72], tint=[.92, .09, .04],
                     scale=2.23, amount=0 if i == 6 else .64 if i == 9 else 1)
        if i == 8:
            paint["albedo_map"] = "Tint.png"
        name = f"Paint{i}.material.json"
        (assets / name).write_text(json.dumps(paint))
        source += f'    entity Ink{i} {{ type=material; material_file="{name}"; }}\n'
        source += f"    entity Sample{i} {{ type=box; material=Ink{i}; pos={i%5-2},{.5-i//5},0; size=0.96,0.96,0.24; }}\n"
    (assets / "Stage.tnm").write_text(source + "}\n")
    return project


def capture(game, path, mode, *runner):
    run(*runner, game, "--headless", "--renderer", mode, "--ticks", 2, "--no-audio", "--view", "albedo",
        "--aa", "off", "--rays", "native", "--width", W, "--height", H, "--capture", path)
    return Image.open(path).convert("RGB")


def reference(project, root, backend="cpu"):
    output = root / backend
    render("--scene", project / "assets/Stage.tnm", "--spp", 1, "--width", W, "--height", H,
           "--aov-dir", output, "-o", root / f"{backend}.pfm", backend=backend)
    data = pfm(output / "albedo.pfm", W, H, 3)
    values = bytes(min(255, int(max(0, v)**.5 * 255)) for v in data)
    return Image.frombytes("RGB", (W, H), values).transpose(Image.Transpose.FLIP_TOP_BOTTOM)


def region(image, i):
    x, y = 96 * (i % 5), 96 * (i // 5)
    return image.crop((x+6, y+6, x+90, y+90))


def inspect(name, image, expected):
    print(name, image.size, flush=True)
    assert image.size == (W, H)
    for i in range(10):
        tile = region(image, i)
        stats = ImageStat.Stat(tile)
        errors = ImageStat.Stat(ImageChops.difference(tile, region(expected, i)))
        # Allow 8-bit encoding and small differences in fused operations, while
        # rejecting a change in hash, coordinate space, layering or tint weight.
        assert max(errors.mean) < 1.6, (name, i, errors.mean)
        if i in (0, 6):
            assert max(stats.stddev) == 0
        else:
            assert stats.stddev[0] > 4, (name, i, stats.stddev)
    # Same wood sample translated by one unit, including its local Z.
    shift = ImageChops.difference(region(image, 2), region(image, 7))
    assert max(ImageStat.Stat(shift).mean) < .5
    assert region(image, 0).tobytes() == region(image, 6).tobytes()


def compare(root):
    project = create(root)
    expected = reference(project, root)
    run(EXE, "build", project, "--target", "linux-live", "--release")
    modes = ["software"]
    if env.get("TENON_TEST_RENDERER") == "gpu":
        modes.append("gpu")
    for mode in modes:
        image = capture(project / "build/linux-live/game", root / (mode+".png"), mode)
        inspect(mode, image, expected)
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX", str(root / "wine"))
        run(EXE, "build", project, "--target", "windows", "--release")
        image = capture(project / "build/windows/game.exe", root / "windows.png",
                        "software", "xvfb-run", "-a", wine)
        inspect("Windows", image, expected)
    if shutil.which("node") and shutil.which(env.get("CHROME", "google-chrome")):
        run(EXE, "build", project, "--target", "web", "--release")
        for mode in modes:
            env["TENON_TEST_RENDERER"] = mode
            run("node", folder / "browser.mjs", project / "build/web", "patterns", root)
            name = "webgpu" if mode == "gpu" else "wasm-rt"
            inspect(name, Image.open(root / (name+".png")).convert("RGB"), expected)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-patterns-") as temp:
        compare(Path(temp))
