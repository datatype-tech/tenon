"""Layer order must survive packaging and rendering on three platforms."""
import copy
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from PIL import Image

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "cli"))
from transparency import stack, glb
from assets import mesh


def shadow_chart():
    # One matte panel, seven strips. The direction shifts the projected
    # panes left of the primary rays. The sixth strip has two blockers.
    doc, raw = mesh()
    doc["extensions"]["KHR_lights_punctual"]["lights"][0]["intensity"] = 5.8
    angle = math.atan(1.5)/2
    camera = doc["nodes"][3]
    light = camera.pop("extensions")
    doc["nodes"] = [camera, {"extensions": light,
                              "rotation": [0, math.sin(angle), 0, math.cos(angle)]},
                    {"mesh": 0, "translation": [-1.2, 0, -1], "scale": [1.15, 3.6, 1]}]
    doc["materials"][0]["pbrMetallicRoughness"].update(baseColorFactor=[.42, .42, .42, 1],
                                                        roughnessFactor=.38)
    for row, panes in enumerate([[], [.25], [.49], [.51], [.75], [.5, .25], [1]]):
        for k, alpha in enumerate(panes):
            material = len(doc["materials"])
            quad = copy.deepcopy(doc["meshes"][0])
            quad["primitives"][0]["material"] = material
            doc["meshes"].append(quad)
            doc["materials"].append({"alphaMode": "BLEND", "pbrMetallicRoughness":
                                     {"baseColorFactor": [.1, .1, .1, alpha], "metallicFactor": 0}})
            doc["nodes"].append({"mesh": material, "scale": [.88, .35, 1],
                                 "translation": [.3+.75*k, (3-row)*.45, .5*k]})
    doc["scenes"][0]["nodes"] = list(range(len(doc["nodes"])))
    return glb(doc, raw)


def verify_shadows(name, *args):
    path = root / (name + "-shadows.png")
    run(*args, "--intro", "--ticks", "2", "--stride", "1", "--width", "256", "--height",
        "256", "--fx", "2", "--aa", "off", "--rays", "native", "--no-audio", "--capture", path)
    with Image.open(path) as im:
        image = im.convert("RGB")
    # Undo the live player curve before measuring relative transmission.
    def energy(x, j):
        encoded = image.getpixel((x, round(128+(j-3)*28.8)))[0]/255
        return encoded**2/(1-encoded**2)
    for x in range(44, 59):
        samples = [energy(x, j) for j in range(7)]
        lit, dark = samples[0], samples[-1]
        assert lit - dark > .2, samples
        ratios = [(value-dark)/(lit-dark) for value in samples]
        if x == 44:
            print(name, "transmission", ratios, flush=True)
        expected = [1, .75, .51, .49, .25, .375, 0]
        assert all(abs(a-b) < .025 for a, b in zip(ratios, expected)), (x, ratios)



def run(*args):
    result = subprocess.run(args, cwd=root, env=env, capture_output=True, text=True, timeout=180)
    assert result.returncode == 0, (result.args, result.stdout, result.stderr)
    print(result.stdout)


def inspect_front(game, renderer):
    # Only the front-most 25% red pane supplies these attributes. Its
    # emission is shown with the live tone curve before any compositing.
    for view, rgb in [("opacity", (64, 64, 64)), ("emission", (190, 0, 0))]:
        path = root / f"{renderer}-{view}.png"
        run(game, "--headless", "--renderer", renderer, "--ticks", "1", "--width", "256",
            "--height", "256", "--rays", "native", "--view", view, "--no-audio",
            "--capture", path)
        with Image.open(path) as frame:
            value = frame.convert("RGB").getpixel((160, 128))
        assert all(abs(a-b) <= 1 for a, b in zip(rgb, value)), (view, value)


def verify(name, *args, effects=2):
    path = root / (name + ".png")
    run(*args, "--ticks", "2", "--stride", "1", "--width", "256", "--height", "256",
        "--fx", str(effects), "--no-audio", "--capture", path)
    with Image.open(path) as im:
        image = im.convert("RGB")
    # All three quads share a diagonal. Drawing that edge twice would
    # change the weights of the first two layers at the center.
    print(name, image.getpixel((160, 128)))
    for x in range(146, 165):
        for y in range(119, 138):
            r, g, b = image.getpixel((x, y))
            assert r > 25 and g > r + 10 and b > r + 10 and abs(g - b) < 9, (x, y, r, g, b)
    return image.tobytes()


env = dict(os.environ, SDL_VIDEODRIVER="x11", LIBGL_ALWAYS_SOFTWARE="1",
           SDL_AUDIODRIVER="dummy", WINEDEBUG="-all")
gpu = env.get("TENON_TEST_RENDERER") == "gpu"
with tempfile.TemporaryDirectory(prefix="tenon-alpha-") as tmp:
    root = Path(tmp)
    project = root / "Panes"
    cli = Path(sys.argv[1]).resolve()
    run(cli, "init", project)
    shutil.copyfile(here / "material.bid", project / "game.bid")
    (project / "assets").mkdir()
    (project / "assets/layers.glb").write_bytes(glb(*stack()))
    (project / "assets/shadows.glb").write_bytes(shadow_chart())
    run(cli, "build", project, "--target", "linux-live", "--release")
    game = project / "build/linux-live/game"
    env["TENON_SOFTWARE_THREADS"] = "1"
    single = verify("serial", game, "--headless")
    inspect_front(game, "software")
    verify_shadows("cpu", game, "--headless", "--renderer", "software")
    if gpu:
        inspect_front(game, "gpu")
        verify_shadows("compute", game, "--headless", "--renderer", "gpu")
    env["TENON_SOFTWARE_THREADS"] = "4"
    assert single == verify("parallel", game, "--headless")
    if gpu and shutil.which("xvfb-run"):
        for fx in (0, 2):
            verify(f"gl-{fx}", "xvfb-run", "-a", game, "--renderer", "gpu", effects=fx)
    run(cli, "build", project, "--target", "windows", "--release")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        env.setdefault("WINEPREFIX", str(root / "wine"))
        player = ["xvfb-run", "-a", wine, project / "build/windows/game.exe"]
        verify("win", *player, "--headless")
        verify_shadows("win", *player, "--headless")
        if gpu:
            verify("win-gl", *player, "--renderer", "gpu")
    run(cli, "build", project, "--target", "web", "--release")
    if shutil.which("node") and shutil.which("google-chrome"):
        for renderer in (["gpu", "software"] if gpu else ["software"]):
            env["TENON_TEST_RENDERER"] = renderer
            run("node", here / "browser.mjs", project / "build/web", "layers")
