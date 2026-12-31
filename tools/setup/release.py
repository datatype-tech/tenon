"""Build the desktop distribution and optional static preview inputs without publishing them."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from payload import EDITOR, GAMES, ROOT, VERSION

sys.path.insert(0, str(ROOT / "tools/preview"))
from catalog import GAMES as EXHIBITS  # noqa: E402
import lesson  # noqa: E402


def run(*command, **env):
    subprocess.run(command, check=True, env={**os.environ, **env})


def build_target(cli, project, target):
    """Compile the same initialized sources for every player."""
    run(cli, "build", project, "--target", target, "--release",
        TENON_WEB_WORKERS="auto" if target == "web" else "1",
        TENON_WEB_BUNDLES="1" if target == "web" else "0")


def covers(cli, work, projects):
    """Render illustrations directly from the desktop game builds and their scenes."""
    out = work / "covers"
    out.mkdir()
    shutil.copyfile(ROOT / "guides/media/meridian.png", out / "Tenon-Meridian.png")
    for name, asset, option, value in (
        ("Rehearsal", "motion/assets/Rehearsal.tnm", "--time", "0.65"),
        ("Beacon", "beacon/assets/Beacon.tnm", "--time", "1.65"),
        ("Counterform", "counterform/assets/Counterform.tnm", "--time", "1.65"),
        ("Afterglow", "optics/assets/Afterglow.tnm", "--exposure", "0.31"),
        ("Yard", "duet/assets/Yard.tnm", "--time", "1.65"),
    ):
        scene = projects / asset
        run(cli, "render", "--scene", scene, "--backend", "cpu", "--quality", "photo",
            "--bounces", "5", "--tone", "filmic", "--headless", "--threads", "2", "--width", "912",
            "--height", "513", "--spp", "28", option, value, "-o", out / f"Tenon-{name}.png")
    for slug, title, ticks in (("crossing", "Ember", "396"), ("cloister", "Cloister", "299"),
                               ("voyage", "Voyage", "312"), ("relay", "Relay", "25"),
                               ("flux", "Flux", "60"), ("lantern", "NightQuay", "3")):
        game = projects / slug / "build/linux-live/game"
        run(game, "--headless", "--renderer", "software", "--demo", "--intro", "--width", "960",
            "--height", "540", "--rays", "960", "--fx", "2", "--ticks", ticks, "--stride", "30",
            "--no-hud", "--no-audio", "--photo", "12", "--capture", out / f"Tenon-{title}.png")


def installers(work, bid, scratch, tools=()):
    """Package both platforms from identical editor resources."""
    for system, arch in EDITOR.items():
        suffix = "run" if system == "linux" else "exe"
        out = work / "packages" / f"Tenon-Setup-{arch}.{suffix}"
        run(sys.executable, "-B", ROOT / "tools/setup/build.py", "--platform", system,
            "--editor", work / "tools", "--engine", scratch / "kit", "--bid", bid,
            "--games", scratch / "offline", "--output", out, *tools)
        run(sys.executable, "-B", ROOT / "tools/setup/audit.py", out)


def assemble(build, bid, work, web, scratch, tools=()):
    """Use a private intermediate directory in compact mode, or preserve the SDK by default."""
    if tuple(game.project for game in EXHIBITS) != tuple(GAMES):
        raise ValueError("Desktop and web project catalogs disagree")
    run("cmake", "--install", build, "--prefix", scratch / "kit")
    cli = scratch / "kit/bin/tenon"
    if subprocess.check_output([cli, "--version"], text=True).strip() != "Tenon " + VERSION:
        raise ValueError("The installed SDK and source tree versions must match")
    for kind in ("web", "linux-live", "windows"):
        run(cli, "doctor", "--target", kind)
    run(sys.executable, "-B", ROOT / "tools/editor/sample.py", build / "bin/tenon", work / "editor",
        TENON_WEB_WORKERS="1", TENON_WEB_BUNDLES="0")
    for arch in EDITOR:
        run(sys.executable, "-B", ROOT / "tools/editor/desktop.py", work / "editor",
            "--target", arch, "-o", work / "tools", "--zip")
    projects = scratch / "offline"
    projects.mkdir()
    for slug in GAMES:
        project = projects / slug
        run(cli, "init", project, "--template", slug)
        for target in ("linux-live", "windows"):
            build_target(cli, project, target)
        if scratch != work:
            # A compact release has its own temporary projects. Retain only their finished clients.
            objects = project / "build/.tenon-objects"
            if objects.is_dir():
                shutil.rmtree(objects)
    installers(work, bid, scratch, tools)
    if not web:
        return
    covers(cli, work, projects)
    if scratch != work:
        # Only the temporary directory created for this invocation is eligible.
        for slug in GAMES:
            shutil.rmtree(projects / slug / "build")
    (work / "apps").mkdir()
    for game in EXHIBITS:
        project = projects / game.project
        build_target(cli, project, "web")
        (project / "build/web").rename(work / "apps" / game.project)
        if scratch != work:
            shutil.rmtree(project / "build")
    lesson.build(projects, work)


def release(build, bid, work, web, compact=False, vulkan_headers=None, esbuild=None):
    tools = []
    for flag, source in [("--vulkan-headers", vulkan_headers), ("--esbuild", esbuild)]:
        if source:
            tools.extend([flag, Path(source).resolve(strict=True)])
    work.mkdir(parents=True)
    os.environ.setdefault("TENON_SHARED_CACHE", str(work / "cache"))
    os.environ.setdefault("BINARYEN_CORES", "2")
    if compact:
        with tempfile.TemporaryDirectory(dir=work, prefix=".staging-") as staging:
            assemble(build, bid, work, web, Path(staging), tools)
    else:
        assemble(build, bid, work, web, work, tools)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True, help="CMake Release build directory")
    parser.add_argument("--bid", type=Path, required=True, help="Bid 0.5.0 source with build/bid")
    parser.add_argument("--output", type=Path, required=True, help="New work directory")
    parser.add_argument("--vulkan-headers", type=Path, help="Include the game library's local DLSS builder")
    parser.add_argument("--esbuild", type=Path, help="Include the frame review page and standalone reader")
    parser.add_argument("--web", action="store_true", help="Also build all interactive releases and covers")
    parser.add_argument("--compact", action="store_true", help="Use temporary SDK and game build directories")
    args = parser.parse_args()
    try:
        release(args.build.resolve(), args.bid.resolve(), args.output.resolve(), args.web, args.compact,
                args.vulkan_headers, args.esbuild)
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.error(str(error))
