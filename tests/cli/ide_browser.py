"""Run the editor's actual browser client against a disposable project."""
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile

from common import EXE
from ide_host import live


def browser():
    node, chrome, mode = sys.argv[2:]
    driver = Path(__file__).resolve().parents[1] / "portable/ide.mjs"
    with tempfile.TemporaryDirectory(prefix="tenon-ide-") as folder:
        project = Path(folder) / "Garden"
        template = "meridian"
        if mode == "lantern":
            template = "lantern"
            driver = driver.with_name("ide_lantern.mjs")
        if mode in ("recovery", "behavior", "abilities", "functions", "history", "values", "native", "paged", "world", "paint", "instances", "material_layers", "device_reports", "surface_signals", "graph_inputs", "variant", "texture", "film_channels", "film_inputs", "film_variants", "film_collections", "team", "effects", "physics", "landscape", "partition", "hud_view", "coedit", "walk"):
            template = "scene" if mode in ("native", "paged", "world", "paint", "instances", "material_layers", "device_reports", "surface_signals", "graph_inputs", "variant", "texture", "film_channels", "film_inputs", "film_variants", "film_collections", "team", "effects", "physics", "landscape", "partition", "hud_view", "coedit", "walk") else "starter"
            driver = driver.with_name("ide_recovery.mjs")
        if mode in ("peers", "rig", "balance", "match", "localized"):
            template = "motion" if mode != "peers" else "coop"
            driver = driver.with_name("ide_recovery.mjs")
        subprocess.run([EXE, "init", project, "--template", template], check=True, timeout=60)
        if mode == "paged":
            driver = driver.with_name("ide_recovery.mjs")
            source = Path(__file__).resolve().parents[2] / "samples/meridian/assets/marble_bust_01/marble_bust_01.gltf"
            shutil.copytree(source.parent, project / "assets/marble_bust_01")
            shutil.copyfile(source.parents[3] / "library/props/Bridge_L1.glb", project / "assets/Bridge.glb")
            target = project / "assets/Marble.tvg"
            subprocess.run([EXE, "cluster", source, "--part", "0", "-o", target], check=True, timeout=90)
            (project / "assets/Broken.tvg").write_bytes(target.read_bytes()[:-8])
        if mode == "localized":
            driver = driver.with_name("ide_local_assets.mjs")
            root = Path(__file__).resolve().parents[2] / "samples"
            for source in ("library/physics/Gantry.physics.json", "library/landscape/Beacon.terrain.json",
                           "library/effects/Arc.tnfx", "levels/Celadon.material.json", "levels/Mezzanine.tnav"):
                shutil.copyfile(root / source, project / "assets" / Path(source).name)
        if mode == "language":
            driver = driver.with_name("ide_language.mjs")
            (project / "assets/保存.txt").write_text("检查器 · 全部保存\n")
        if mode == "partition":
            from partition import district
            district(project)
        if mode == "landscape":
            sample = Path(__file__).resolve().parents[2] / "samples/library/landscape/Beacon.terrain.json"
            shutil.copyfile(sample, project / "assets" / sample.name)
        if mode == "physics":
            root = Path(__file__).resolve().parents[2]
            for source in ("samples/library/physics/Gantry.physics.json", "templates/motion/Courier.physics.json"):
                shutil.copyfile(root / source, project / "assets" / Path(source).name)
            shutil.copyfile(root / "samples/library/characters/Courier_L2.glb", project / "assets/Courier.glb")
        if mode == "effects":
            sample = Path(__file__).resolve().parents[2] / "samples/library/effects/Arc.tnfx"
            shutil.copyfile(sample, project / "assets" / sample.name)
        if mode in ("paint", "instances", "material_layers", "texture", "graph_inputs", "film_inputs"):
            sample = Path(__file__).resolve().parents[2] / "samples/levels/Celadon.material.json"
            shutil.copyfile(sample, project / "assets" / sample.name)
        if mode in ("graph_inputs", "film_inputs"):
            scene = project / "assets/Stage.tnm"
            surface = 'color=0.81,0.443,0.18; metallic=0.71; roughness=0.198;'
            original = scene.read_text()
            assert original.count(surface) == 1
            scene.write_text(original.replace(surface, 'material_file="Celadon.material.json";'))
        if mode == "material_layers":
            import json
            from image_fixture import png
            material = project / "assets/Celadon.material.json"
            properties = json.loads(material.read_bytes())
            properties["occlusion_map"] = "White.png"
            material.write_text(json.dumps(properties))
            (project / "assets/White.png").write_bytes(png(4, 4, [255] * 48, 3))
            (project / "assets/Slate.png").write_bytes(png(4, 4, [60, 125, 180] * 16, 3))
        if mode == "texture":
            file = project / "assets/Stage.tnm"
            link = '    entity Flutes { type=material; material_file="Celadon.material.json"; }\n'
            file.write_text(file.read_text().replace("    entity Slate", link + "    entity Slate"))
        if mode == "team":
            from team_demo import stage
            stage(project)
        if mode == "world":
            (project / "tenon.workers").write_text("2\n")
        if mode == "patch":
            from studio_patch import stage
            stage(project)
            driver = driver.with_name("ide_patch.mjs")
        original = {p: p.read_bytes() for p in project.rglob("*") if p.is_file() and not p.is_symlink()}
        import_tree = Path(folder) / "Sculpture"
        if mode == "browser":
            shutil.copytree(project / "assets/marble_bust_01", import_tree)
        lang = ["--lang", "en"] if mode in ("language", "localized") else []
        with live("editor", project, *lang) as request:
            env = os.environ.copy()
            env.setdefault("CHROME", chrome)
            subprocess.run([node, driver, request.url, mode, import_tree, project], check=True, timeout=440, env=env)
        for path, expected in original.items():
            assert path.read_bytes() == expected, path


if __name__ == "__main__":
    browser()
