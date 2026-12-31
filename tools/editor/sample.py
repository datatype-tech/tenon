"""Export a self-contained, static Editor tour from a fresh public Meridian template."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

SDK = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(SDK / "editor/publish"), str(SDK / "editor")]
from ide import files, language, routes, scene  # noqa: E402
from library.graph import Graph  # noqa: E402
from project import Project  # noqa: E402


def write(file, data):
    file.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")


def shell(dest, engine=None):
    from navigation import pack
    (dest / "nav-panel.js").write_text(pack.panel(), "utf8")
    (dest / "game").mkdir(exist_ok=True)
    (dest / "game/nav-worker.js").write_text(pack.read("worker.js"), "utf8")
    write(dest / "nav-kernel.json", {"wasm": pack.solver(engine or SDK / "bin/tenon")})
    for name, source in routes.STATIC.items():
        if name in {"hub.html", "hub.css", "hub.js"}:
            continue
        if name == "index.html":
            text = source.read_text().replace("<head>", '<head>\n<meta name="tenon-sample" content="meridian">')
            (dest / name).write_text(text, encoding="utf8")
        else:
            shutil.copyfile(source, dest / name)
    write(dest / "sdk.json", language.sdk())
    root = SDK / "templates/scene"
    version = (SDK / "bid.mod").read_text().split()[2]
    write(dest / "scene.json", {"bid.mod": f"package game 0.1.0\nrequire tenon {version} .tenon/sdk\n",
                                "main.bid": (root / "main.bid").read_text(),
                                "game.bid": (root / "game.bid").read_text(),
                                "tenon.assets": "# Project resources only\n",
                                "assets/Stage.tnm": (root / "Stage.tnm").read_text()})
    stage = SDK / "templates/motion"
    actor = (SDK / "samples/library/characters/Courier_L2.glb").read_bytes()
    write(dest / "motion.json", {
        "bid.mod": f"package game 0.1.0\nrequire tenon {version} .tenon/sdk\n",
        "main.bid": (stage / "main.bid").read_text(), "game.bid": (stage / "game.bid").read_text(),
        "tenon.assets": "# Project resources only\n",
        "assets/Rehearsal.tnm": (stage / "Rehearsal.tnm").read_text(),
        "assets/Rehearsal.film.json": (stage / "Rehearsal.film.json").read_text(),
        "assets/Courier.physics.json": (stage / "Courier.physics.json").read_text(),
        "assets/Balance.rig.json": (stage / "Balance.rig.json").read_text(),
        "assets/Courier.rig.json": (stage / "Courier.rig.json").read_text(),
        "assets/Courier.match.json": (stage / "Courier.match.json").read_text(),
        "assets/Courier.tnam": (stage / "Courier.tnam").read_text(),
        "assets/Courier.glb": {"base64": base64.b64encode(actor).decode("ascii")},
    })


def player(root, dest):
    here = dest / "game"
    here.mkdir(exist_ok=True)
    for name in [*(SDK / "portable/web-files.txt").read_text().splitlines(), "game.wasm"]:
        shutil.copyfile(root / name, here / name)
    shutil.copytree(root / "licenses", here / "licenses")
    shutil.copyfile(SDK / "editor/ide/bridge.js", here / "bridge.js")
    for file in (Path(__file__).parent / "web").glob("*.js"):
        shutil.copyfile(file, here / file.name)
    run = here / "player.js"
    script = run.read_text()
    start = "engine = await workers.load(imports);"
    if script.count(start) != 1:
        raise ValueError("Web player initialization changed")
    run.write_text(script.replace(start, start + "\n    await (await import('./play-assets.js')).install(engine);"))
    html = here / "index.html"
    html.write_text(html.read_text().replace("</head>", '<script src="bridge.js" data-ide="self"></script>\n</head>'))


def content(project, dest, photo, projects):
    from templates import fingerprints
    root = project.root
    tree = routes.listing(project)
    tree.update(id="sample-meridian-v1", runtime="game/", title="Meridian", templates=fingerprints(projects))
    with zipfile.ZipFile(dest / "Meridian.zip", "w", compression=zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
        for item in tree["items"]:
            name = item["path"]
            if item["kind"] == "dir":
                continue
            path = files.locate(root, name)
            raw = path.read_bytes()
            item["stamp"] = hashlib.sha256(raw).hexdigest()
            archive.writestr(name, raw)
            if path.suffix in {".gltf", ".glb", ".tnm"}:
                thumb = item["stamp"][:16] + ".png"
                (dest / thumb).write_bytes(scene.thumbnail(project, name, full=path.suffix != ".tnm"))
                item["thumbnail"] = thumb
    write(dest / "tree.json", tree)
    write(dest / "graph.json", Graph(project.app, root, root / "assets").scan())
    path = "assets/Atrium.tnm"
    snap = scene.scene(project, dict(path=path, text=(root / path).read_text(), width=1920, photo=photo))
    write(dest / "view.json", snap)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--photo", action="store_true")
    args = parser.parse_args()
    sdk = args.engine.resolve(strict=True)
    dest = args.output.absolute()
    if dest.exists():
        parser.error("choose a new output folder")
    with tempfile.TemporaryDirectory(prefix="tenon-editor-tour-") as temp:
        game = Path(temp) / "Meridian"
        subprocess.run([sdk, "init", game, "--template", "meridian"], check=True)
        app = Project(sdk, game)
        with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".tour-") as tmp:
            stage = Path(tmp) / "site"
            stage.mkdir()
            shell(stage, sdk)
            from templates import collect
            projects = collect(sdk, Path(temp), stage)
            content(app, stage, args.photo, projects)
            from viewport import build
            view = Path(temp) / "Viewport"
            app_files = Path(temp) / "Web"
            build(sdk.parent.parent, view, app_files, game, projects)
            player(app_files, stage)
            build(sdk.parent.parent, view, stage / "game/viewport.wasm")
            stage.rename(dest)
    print("Tenon Editor sample", dest)


if __name__ == "__main__":
    main()
