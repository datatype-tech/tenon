"""Build a game from its original Bid sources using a target-specific SDK view."""
import argparse
import concurrent.futures
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from pack import pack, notices, shaders
from toolchain import Compiler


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
    shutil.copyfile(sdk / "bid.mod", overlay / "bid.mod")
    for folder in ("engine", "native", "samples"):
        mirror(sdk / folder, overlay / folder)
    mirror(sdk / "portable/sdk", overlay)
    return root


def build_one(args):
    sdk = Path(__file__).resolve().parent.parent
    project = args.project.resolve()
    output = project / "build"
    if (project / "build").is_symlink() or not (project / "main.bid").is_file():
        raise ValueError("Expected a Bid game with a local build directory")
    output.mkdir(exist_ok=True)
    compiler = Compiler(sdk, project, args.engine_build.resolve(), args.target, args.bid)
    with tempfile.TemporaryDirectory(prefix=".tenon-", dir=output) as directory:
        work = Path(directory)
        root = stage(work, sdk, project)
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            host = pool.submit(compiler.host, work)
            symbols = compiler.game(work, root, args.release)
            fonts = pack(work, args.target, sdk, project, symbols)
            shaders(work, sdk, args.target)
            objects = host.result()
        out = work / "out"
        out.mkdir()
        compiler.link(work, out, objects)
        notices(sdk, compiler.runtime, compiler.includes, out, fonts, args.target, compiler.sdl, compiler.vk)
        if args.target == "web":
            for name in (sdk / "portable/web-files.txt").read_text().splitlines():
                source = sdk / "portable/web" / name
                if Path(name).name != name or not source.is_file() or source.is_symlink():
                    raise ValueError(f"Missing web runtime file {name}")
                shutil.copyfile(source, out / name)
        if not args.check:
            destination = output / ("linux-live" if args.target == "linux" else args.target)
            if destination.is_symlink():
                raise ValueError(f"Build output is a symbolic link: {destination}")
            destination.mkdir(exist_ok=True)
            for f in sorted(out.rglob("*")):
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
    parser.add_argument("target", choices=["web", "windows", "linux"])
    parser.add_argument("--engine-build", type=Path, default=Path("build"))
    parser.add_argument("--bid", default="bid")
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
