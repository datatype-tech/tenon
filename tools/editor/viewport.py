"""Compile the engine's TML, editing, BVH and rendering code for the static IDE."""
import argparse
from pathlib import Path
import shutil
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "portable"))
from build import stage  # noqa: E402
import webpage  # noqa: E402
from pack import pack, notices, shaders  # noqa: E402
from toolchain import Compiler  # noqa: E402
import manifest  # noqa: E402


def build(engine, project, output, game=None, projects=None):
    project.mkdir(parents=True, exist_ok=True)
    manifest_file = f"package viewport 0.1.0\nrequire tenon {manifest.current(ROOT)} .tenon/sdk\n"
    (project / "bid.mod").write_text(manifest_file)
    shutil.copyfile(HERE / "stage.bid", project / "main.bid")
    compiler = Compiler(ROOT, project, engine.resolve(), "web", "bid")
    compiler.threads = 1
    compiler.common.append("-DTENON_EDITOR_WASM")
    cache = project / "build"
    cache.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".editor-", dir=cache) as folder:
        work = Path(folder)
        code = stage(work, ROOT, game or project)
        if game:
            from templates import compile_templates
            compile_templates(code, projects)
            shutil.copyfile(HERE / "play.bid", code / "main.bid")
            shutil.copyfile(ROOT / "templates/scene/game.bid", code / "gallery.bid")
            shutil.copyfile(ROOT / "templates/motion/game.bid", code / "rehearsal.bid")
        symbols = compiler.game(work, code, True)
        # Browser projects supply their own assets. The fixed player also needs the SDK's
        # shared level, model and sound resources. The scene worker needs none of them.
        shared = work / "shared"
        shared.mkdir()
        if not game:
            (shared / "tenon.assets").touch()
        fonts = pack(work, "web", ROOT, shared, symbols)
        with (work / "index.c").open("a", encoding="utf-8") as stream:
            stream.write((HERE / "stage.c").read_text(encoding="utf-8"))
        shaders(work, ROOT, "web")
        objects = compiler.host(work)
        out = work / "out"
        out.mkdir()
        compiler.link(work, out, objects, symbols)
        if game:
            notices(ROOT, compiler.runtime, compiler.includes, out, fonts, "web", compiler.sdl, compiler.vk)
            webpage.stage(ROOT, game, out)
            shutil.copytree(out, output)
        else:
            shutil.copyfile(out / "game.wasm", output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine_build", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="tenon-viewport-") as tmp:
        build(args.engine_build, Path(tmp), args.output)
