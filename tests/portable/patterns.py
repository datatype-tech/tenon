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
    # Opposing unit normals cancel once a footprint spans many texels.
    # The flat swatch and the resolved low-frequency one must stay glossy.
    for key, n, dx, z in [("Fine", 512, 76, 230), ("Broad", 4, 76, 230), ("Flat", 256, 0, 255)]:
        row = bytes((128-dx, 128, z, 128+dx, 128, z)) * (n*n//2)
        Image.frombytes("RGB", (n, n), row).save(assets / (key+".png"))
    source = """level Stage {
    entity Lens { type=camera; pos=0,0,4; target=0,0,0; ortho=2; }
    entity Key { type=sun; direction=0.25,-0.6,-0.8; intensity=2; }
"""
    for i, kind in enumerate(["none", "tile", "wood", "stone", "strata", "moss", "wood", "wood", "stone", "strata"]):
        paint = dict(version=1, pattern=kind, color=[.08, .09, .72], tint=[.92, .09, .04],
                     scale=2.23, amount=0 if i == 6 else .64 if i == 9 else 1)
        if i in (0, 6, 8):
            paint.update(roughness=.16, normal_map={0: "Fine.png", 6: "Broad.png", 8: "Flat.png"}[i])
        if i == 8:
            paint["albedo_map"] = "Tint.png"
            paint["surface_graph"] = {
                "size": 32, "nodes": [{"id": "UV", "op": "uv"}, {"id": "Ink", "op": "albedo", "a": "UV"}],
                "outputs": {"color": "Ink"}}
        if i == 9:
            paint["surface_graph"] = {
                "size": 128,
                "nodes": [
                    {"id": "Mix", "op": "mix", "a": "Light", "b": "Blue", "c": "Flow"},
                    {"id": "Flow", "op": "noise", "a": "UV", "value": 6},
                    {"id": "UV", "op": "uv"},
                    {"id": "Light", "op": "color", "value": [1, .8, .35]},
                    {"id": "Blue", "op": "color", "value": [.08, .4, .91]}
                ],
                "outputs": {"color": "Mix", "roughness": "Flow", "height": "Flow"}}
            paint["normal_scale"] = 0.4
        name = f"Paint{i}.material.json"
        params = {}
        if i == 7:
            # Recover tile 2's pattern using only level parameters over a different base file.
            params.update(color=paint["color"], scale=paint["scale"], amount=paint["amount"])
            paint.update(color=[.95, .74, .32], scale=7.0, amount=.07)
        if i == 9:
            params["nodes"] = {"Blue": paint["surface_graph"]["nodes"][-1]["value"]}
            paint["surface_graph"]["nodes"][-1]["value"] = [1, .8, .35]
        (assets / name).write_text(json.dumps(paint))
        patch = f" material_params={json.dumps(json.dumps(params))};" if params else ""
        source += f'    entity Ink{i} {{ type=material; material_file="{name}";{patch} }}\n'
        source += f"    entity Sample{i} {{ type=box; material=Ink{i}; pos={i%5-2},{.5-i//5},0; size=0.96,0.96,0.24; }}\n"
    (assets / "Stage.tnm").write_text(source + "}\n")
    return project


def inspect_roughness(name, channel):
    def mean(i):
        return ImageStat.Stat(region(channel, i)).mean[0]
    samples = [mean(i) for i in (0, 6, 8)]
    print(name, "GGX roughness (8 bit)", samples, flush=True)
    # .16 for resolved normals, .5401 after the two slopes average out.
    assert 135 <= samples[0] <= 140, (name, samples)
    assert all(39 <= v <= 43 for v in samples[1:]), (name, samples)


def capture(game, path, mode, *runner):
    run(*runner, game, "--headless", "--renderer", mode, "--ticks", 2, "--no-audio", "--view", "albedo",
        "--aa", "off", "--rays", "native", "--width", W, "--height", H, "--capture", path)
    rough = path.with_suffix(".rough.png")
    run(*runner, game, "--headless", "--renderer", mode, "--ticks", 2, "--no-audio", "--view", "roughness",
        "--aa", "off", "--rays", "native", "--width", W, "--height", H, "--capture", rough)
    inspect_roughness(path.stem, Image.open(rough).convert("L"))
    return Image.open(path).convert("RGB")


def reference(project, root, backend="cpu"):
    output = root / backend
    render("--scene", project / "assets/Stage.tnm", "--spp", 1, "--width", W, "--height", H,
           "--aov-dir", output, "-o", root / f"{backend}.pfm", backend=backend)
    raw = pfm(output / "roughness.pfm", W, H, 1)
    channel = Image.frombytes("L", (W, H), bytes(round(255 * v) for v in raw))
    inspect_roughness(backend, channel.transpose(Image.Transpose.FLIP_TOP_BOTTOM))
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


def signals(project):
    """Recover two deliberately wrong bindings and a pair of changed PBR channels at runtime."""
    assets = project / "assets"
    path = assets / "Paint6.material.json"
    doc = json.loads(path.read_text())
    doc.update(roughness=.77, color=[.81, .09, .72], normal_map="Fine.png")
    path.write_text(json.dumps(doc))
    stage = assets / "Stage.tnm"
    # Tile 0 samples Detail, while tile 6 reads tile 0's own authored map.
    # Following the link twice would send both tiles to the same mip level.
    first = assets / "Paint0.material.json"
    doc = json.loads(first.read_text())
    doc.update(normal_map="Fine.png", roughness=.64)
    (assets / "Coat.material.json").write_text(json.dumps(doc))
    first.write_text(json.dumps(dict(version=1, parent="Coat.material.json", normal_map="Broad.png", params=dict(roughness=.16))))
    ink = assets / "Paint8.material.json"
    base = dict(json.loads(ink.read_text()), albedo_map="Flat.png")
    (assets / "Print.material.json").write_text(json.dumps(base))
    ink.write_text(json.dumps(dict(version=1, parent="Print.material.json", albedo_map="Tint.png")))
    source = stage.read_text().replace("entity Ink0 {", "entity Ink0 { normal_source=Detail;")
    source = source.rstrip()[:-1] + ' entity Detail {type=material; normal_map="Fine.png";}\n}\n'
    for i in (6, 8):
        original = f"entity Sample{i} {{ type=box; material=Ink{i};"
        assert source.count(original) == 1
        source = source.replace(original, f"entity Sample{i} {{ type=box; material=Ink1;")
    stage.write_text(source)
    rules = [
        dict(id="Start", op="event", key="begin", next="Switch"),
        dict(id="Switch", op="variant", key="Sample6", field="Ink6", value=1, next="Map"),
        dict(id="Map", op="variant", key="Sample8", field="Ink8", value=1, next="Red"),
        dict(id="Red", op="surface", key="Ink6", field="color.r", value=.08, next="Gloss"),
        dict(id="Gloss", op="surface", key="Sample6", field="roughness", value=.16, next="Normal"),
        dict(id="Normal", op="texture", key="Ink6", slot="normal_map", field="Ink0", value=1),
    ]
    (assets / "tenon.logic.json").write_text(json.dumps(dict(version=1, nodes=rules)))


def compare(root):
    project = create(root)
    expected = reference(project, root)
    signals(project)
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
            inspect_roughness(name, Image.open(root / (name+".rough.png")).convert("L"))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-patterns-") as temp:
        compare(Path(temp))
