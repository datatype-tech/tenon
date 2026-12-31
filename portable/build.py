"""Build a game from its original Bid sources using a target-specific SDK view."""
import argparse
import concurrent.futures
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from pack import pack, notices, shaders
from toolchain import Compiler
import chunks
import manifest
import ngx_module
import webpage
import webassets
import wasm


def mirror(source, dest, project=False):
    for directory, dirs, names in os.walk(source):
        root = Path(directory)
        dirs[:] = sorted(name for name in dirs if name not in (".git", "build", ".tenon")
                         and not (root / name).is_symlink())
        local = dest / root.relative_to(source)
        for name in names:
            if not name.endswith(".bid") and name != "bid.mod":
                continue
            path = root / name
            if path.is_symlink():
                raise ValueError(f"Expected a regular Bid source at {path}")
            local.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(path, local / name)
    if project:
        # Preserve relative paths to other local Bid packages.
        manifest = dest / "bid.mod"
        lines = []
        for line in manifest.read_text().splitlines():
            fields = line.split(maxsplit=3)
            if fields[:1] == ["require"] and len(fields) == 4 and fields[1] != "tenon":
                fields[-1] = str((source / fields[-1]).resolve())
                line = " ".join(fields)
            lines.append(line)
        manifest.write_text("\n".join(lines) + "\n")


def stage(work, sdk, project):
    root = work / "project"
    overlay = root / ".tenon/sdk"
    mirror(project, root, True)
    overlay.mkdir(parents=True)
    (overlay / "bid.mod").write_text(manifest.package(sdk, project))
    for folder in ("engine", "native", "samples"):
        mirror(sdk / folder, overlay / folder)
    mirror(sdk / "portable/sdk", overlay)
    return root


def scene_viewer(work, sdk, project, level):
    # Never interpolate a project path into Bid or select a project's HTML.
    path = project / level
    if (not level.startswith("assets/") or not level.lower().endswith(".tnm") or "\\" in level
            or path.resolve() != path or path.relative_to(project).as_posix() != level or not path.is_file()):
        raise ValueError("Expected a local .tnm scene in assets/")
    viewer = work / "viewer"
    viewer.mkdir()
    shutil.copyfile(sdk / "templates/scene/game.bid", viewer / "game.bid")
    (viewer / "main.bid").write_text('var main() => import("game").preview(import("std.fs").read("editor.scene"));\n')
    (viewer / "bid.mod").write_text(f'package game 0.1.0\nrequire tenon {manifest.current(sdk)} .tenon/sdk\n')
    return viewer


def build_one(args):
    sdk = Path(__file__).resolve().parent.parent
    project = args.project.resolve()
    output = project / "build"
    if (project / "build").is_symlink() or not (project / "main.bid").is_file():
        raise ValueError("Expected a Bid game with a local build directory")
    output.mkdir(exist_ok=True)
    level = getattr(args, "preview_scene", None)
    walk = getattr(args, "preview_walk", None)
    if walk is not None and (not level or len(walk.encode()) > 1024 or not isinstance(json.loads(walk), dict)):
        raise ValueError("Walk previews require a level and a spawn request")
    debug = getattr(args, "preview_lines", None)
    if debug and (level is not None or args.target != "web" or args.release or args.check):
        raise ValueError("Source debugging is only available for local Web previews")
    if level is not None and (not level or args.target != "web"):
        raise ValueError("Scene previews require a level and the Web target")
    with tempfile.TemporaryDirectory(prefix=".tenon-", dir=output) as directory:
        work = Path(directory)
        source = scene_viewer(work, sdk, project, level) if level else project
        compiler = Compiler(sdk, project, args.engine_build.resolve(), args.target, args.bid, scene=bool(level))
        adapter = ngx_module.select(args.target, compiler.vk)
        root = stage(work, sdk, source)
        if debug:
            import debug_source
            compiler.debug = debug_source.instrument(root, json.loads(debug.read_text()))
            compiler.preview = "-debug"
        elif (not level and args.target == "web" and not args.release and not args.check
              and os.environ.get("TENON_EDITOR_PREVIEW") == "1"):
            compiler.preview = "-preview"
        compiler.inspect_world = (args.target == "web" and not args.release and not args.check
                                  and os.environ.get("TENON_EDITOR_PREVIEW") == "1")
        if compiler.inspect_world:
            shutil.copyfile(sdk / "editor/ide/simulation.bid", root / ".tenon/sdk/engine/portable/inspection.bid")
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            host = pool.submit(compiler.host, work)
            symbols = compiler.game(work, root, args.release)
            slots = webassets.collect(args, level)
            fonts = pack(work, compiler.target, sdk, project, symbols, level, walk, slots)
            compiler.bundle_bytes = webassets.prepare(work, slots) if slots else 0
            shaders(work, sdk, args.target)
            objects = host.result()
        out = work / "out"
        out.mkdir()
        compiler.link(work, out, objects, symbols)
        notices(sdk, compiler.runtime, compiler.includes, out, fonts, compiler.target, compiler.sdl, compiler.vk)
        if args.target == "web":
            webpage.stage(sdk, source, out)
            wasm.stamp(compiler, out)
            if compiler.inspect_world:
                import preview_world
                preview_world.attach(sdk, out)
            if debug:
                debug_source.attach(sdk, out, compiler.debug)
        if not args.check:
            item = "web-debug" if debug else "web-scene" if level else args.target
            destination = output / ("linux-live" if item == "linux" else item)
            if destination.is_symlink():
                raise ValueError(f"Build output is a symbolic link: {destination}")
            destination.mkdir(exist_ok=True)
            ngx_module.stage(args.target, adapter, out, destination)
            chunks.finish(work, out, destination)
            if args.target == "web":
                wasm.discard_stale(out, destination)
            for f in sorted(out.rglob("*"), key=lambda item: (item.name == ngx_module.RECEIPT, item)):
                name = destination / f.relative_to(out)
                if name.is_symlink():
                    raise ValueError(f"Build output is a symbolic link: {name}")
                if f.is_dir():
                    name.mkdir(exist_ok=True)
                else:
                    f.replace(name)
            print(f"Tenon  {args.target}  {destination}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("project", type=Path)
    parser.add_argument("target", choices=["web", "windows", "linux", "linux-arm64"])
    parser.add_argument("--engine-build", type=Path, default=Path("build"))
    parser.add_argument("--bid", default="bid")
    parser.add_argument("--preview-scene")
    parser.add_argument("--preview-walk")
    parser.add_argument("--preview-lines", type=Path)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--release", action="store_true")
    try:
        build_one(parser.parse_args())
    except subprocess.CalledProcessError as e:
        print(f"Tenon: {Path(e.cmd[0]).name} failed ({e.returncode})", file=sys.stderr)
        return 1
    except (OSError, ValueError) as e:
        print(f"Tenon: {e}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
