"""Regenerate the project browser's local previews with the actual game runtime."""
import argparse
from pathlib import Path
import os
import subprocess
import tempfile

LEVELS = {"scene": "Stage", "celadon": "Stage", "motion": "Rehearsal", "coop": "Yard", "beacon": "Beacon",
          "optics": "Afterglow", "counterform": "Counterform"}
GAMES = {"relay": 25, "flux": 60, "lantern": 3, "duet": 218, "crossing": 396, "cloister": 299, "voyage": 312, "starter": 0}
COVERS = (*LEVELS, *GAMES, "showcase")


def run(*args):
    subprocess.run(args, check=True, timeout=1200)


def capture(app, output, key, work):
    """Leave games and intermediate assets in the build area only."""
    dest = output / (key + ".png")
    level = "falls"
    project = work / key
    size = ("--width", "672", "--height", "378")
    if key != "showcase":
        run(app, "init", project, "--template", key)
    if key == "celadon":
        run(app, "render", "--scene", project / "assets/Stage.tnm", "--timeline",
            project / "assets/Stage.film.json", "--backend", "cpu", "--quality", "photo",
            "--headless", "--threads", "2", "--bounces", "5", "--tone", "filmic", *size,
            "--spp", "26", "--time", "0", "--frames", "1", "--fps", "24", "--once", "-o", dest)
        return
    if key in GAMES:
        run(app, "build", project, "--target", "linux-live", "--release")
        ticks = GAMES[key]
        args = ("--demo", "--intro", "--ticks", str(ticks), "--stride", "30") if ticks else ("--ticks", "1")
        run(project / "build/linux-live/game", "--headless", "--renderer", "software", *size,
            "--no-hud", "--no-audio", "--rays", "672", "--fx", "2", "--photo", "24", *args, "--capture", dest)
        return
    if key in LEVELS:
        level = project / "assets" / (LEVELS[key] + ".tnm")
    options = ("--exposure", "0.31") if key == "optics" else ("--time", "0.65" if key == "motion" else "1.65")
    run(app, "render", "--scene", level, "--backend", "cpu", "--quality", "photo", "--headless",
        "--threads", "2", "--bounces", "5", "--tone", "filmic", *size, "--spp", "32", *options, "-o", dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--only", choices=COVERS, action="append")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("TENON_SOFTWARE_THREADS", "2")
    for key in args.only or COVERS:
        with tempfile.TemporaryDirectory(prefix="tenon-cover-") as scratch:
            capture(args.app.resolve(), args.output.resolve(), key, Path(scratch))
