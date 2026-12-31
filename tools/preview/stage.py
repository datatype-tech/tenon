"""Assemble a fresh directory for the static site. Never write to the live directory."""
import argparse
from digests import sha256_file
from pathlib import Path
import re
import shutil
import subprocess
from zipfile import ZipFile

import bundles
import offline
import library
import pictures
import lesson
import runtime
import workbench
from catalog import GAMES
from check import verify
from downloads import release, setup
from portal import collection

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MEDIA = HERE / "media.sha256"
STATIC = ("preview.css", "gallery.html", "arcade.css", "compact.css", "setup.css")
COMMON = r"index\.html|mark\.svg|[a-z0-9-]+\.(?:css|js)|licenses/[A-Za-z0-9.-]+\.txt"
APP = re.compile(COMMON + r"|game(?:\.parallel)?\.wasm|pages/(?:[0-9a-f]{64}\.(?:tpg|tnb)|index\.txt)")
ARCHIVES = ("beacon", "celadon", "cloister", "coop", "counterform", "crossing", "duet", "flux", "lantern", "optics", "relay", "showcase", "starter", "voyage")
TEMPLATE = r"template-(?:" + "|".join(ARCHIVES) + r")\.zip"
EDITOR = re.compile(r"index\.html|mark\.svg|Meridian\.zip|" + TEMPLATE + r"|[a-z0-9-]+\.(?:js|css|json|txt|png)"
                    r"|game/(?:" + COMMON + r"|(?:game|viewport)\.wasm)")


def copy(source, dest):
    if source.is_symlink() or not source.is_file() or dest.exists():
        raise ValueError(f"Expected one plain asset at {source} -> {dest}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)


def application(source, target, allowed):
    """Export the production player only. Do not copy builds, logs or source projects."""
    for path in sorted(source.rglob("*")):
        name = path.relative_to(source).as_posix()
        if path.is_dir() and not path.is_symlink():
            continue
        if not allowed.fullmatch(name):
            raise ValueError(f"Unexpected web resource: {name}")
        copy(path, target / name)
    if not (target / "index.html").is_file():
        raise ValueError(f"Missing entry page for {source}")


def templates(editor):
    """Fail staging when the project browser and the server's allowlist diverge."""
    if TEMPLATE not in (HERE / "routes.conf").read_text():
        raise ValueError("Web editor template routes have changed")
    for name in (*ARCHIVES, "meridian", "motion", "scene"):
        if not (editor / f"cover-{name}.png").is_file():
            raise ValueError(f"Missing template cover: {name}")
        if name in ("motion", "scene"):
            if not (editor / f"{name}.json").is_file():
                raise ValueError(f"Missing template: {name}")
            continue
        with ZipFile(editor / ("Meridian.zip" if name == "meridian" else f"template-{name}.zip")) as archive:
            if archive.testzip() or not {"main.bid", "bid.mod"} <= set(archive.namelist()):
                raise ValueError(f"Incomplete template: {name}")


def player(source, dest, route, title, esbuild, game):
    """Prepare the independent offline package before sharing runtime files across web players."""
    target = dest / route.lstrip("/")
    application(source, target, APP)
    page = target / "index.html"
    text = page.read_text().replace("<title>Tenon</title>", f"<title>{title} · Tenon</title>")
    page.write_text(text)
    size = offline.pack(game, target, dest / "downloads")
    text = runtime.compact(esbuild, dest / "play", target, text)
    page.write_text(bundles.shared(dest / "play", target, text))
    for module in ("game.wasm", "game.parallel.wasm"):
        if not (target / module).is_file():
            raise ValueError(f"Missing {module} for {title}")
    return size


def arcade(inputs, dest, esbuild=None):
    application(inputs / "editor", dest / "editor", EDITOR)
    templates(dest / "editor")
    workbench.compact(esbuild, dest / "editor")
    sizes = {}
    for game in GAMES:
        title = f"{game.title} · {game.name}"
        sizes[game.project] = player(inputs / "apps" / game.project, dest, game.route, title, esbuild, game)
        if not (dest / game.image).exists():
            copy(inputs / "covers" / game.image, dest / game.image)
    pages = dest / "play/cloister/pages"
    blocks = (pages / "index.txt").read_text().splitlines()
    if not blocks or sorted(blocks) != sorted(p.name for p in pages.glob("*.tpg")):
        raise ValueError("Incomplete Cloister stream")
    for name in blocks:
        if sha256_file(pages / name).hexdigest() + ".tpg" != name:
            raise ValueError(f"Corrupt stream page {name}")
    return sizes


def stage(args):
    dest = args.output
    dest.mkdir(parents=True)
    for name in STATIC:
        copy(HERE / name, dest / name)
    copy(ROOT / "artifacts/tenon-mark-dark.svg", dest / "mark.svg")
    for line in MEDIA.read_text().splitlines():
        name = line.split()[1]
        copy(args.media / name, dest / name)
    verify(dest)
    sizes = arcade(args.inputs, dest, args.esbuild)
    workshop = args.inputs / "lesson"
    lesson.validate(workshop)
    for name in (lesson.ARCHIVE, lesson.ARCHIVE + ".sha256"):
        copy(workshop / name, dest / "downloads" / name)
    subprocess.run(["node", HERE / "check_wasm.mjs", dest, *sorted(dest.rglob("*.wasm"))], check=True)
    bundles.encode(dest)
    library_size = library.bundle(dest, dest / "downloads" / library.LIBRARY)
    files = list(release(args.packages))
    for _, program, sidecar in files:
        for path in (program, sidecar):
            copy(path, dest / "downloads" / path.name)
    copy(args.shots / "setup-zh.png", dest / "Tenon-Setup.png")
    copy(args.shots / "setup-en.png", dest / "Tenon-Setup-English.png")
    for name in ("Tenon-Projects.png", "Tenon-Projects-English.png"):
        copy(args.shots / name, dest / name)
    additional = []
    pairs = (("windows", "setup-win-zh", "setup-win-en", "Windows"),
             ("folders", "setup-custom", "setup-custom-en", "Folders"),
             ("bid", "setup-bid-zh", "setup-bid-en", "Bid"),
             ("titles", "setup-titles-zh", "setup-titles-en", "Titles"),
             ("library", "library-linux-zh", "library-linux-en", "Library"))
    for key, zh, en, heading in pairs:
        if not all((args.shots / (asset + ".png")).is_file() for asset in (zh, en)):
            continue
        additional.append(key)
        copy(args.shots / (zh + ".png"), dest / f"Tenon-Setup-{heading}.png")
        copy(args.shots / (en + ".png"), dest / f"Tenon-Setup-{heading}-English.png")
    covers = pictures.variants(args.cover_encoder, dest, [g.image for g in GAMES])
    version = (ROOT / "bid.mod").read_text().split()[2]
    for english in (True, False):
        home, guide = ("en.html", "setup-en.html") if english else ("index.html", "setup.html")
        (dest / home).write_text(collection(english, sizes, library_size=library_size, covers=covers))
        (dest / guide).write_text(setup(english, files, version, additional))
    for path in [dest, *dest.rglob("*")]:
        path.chmod(0o755 if path.is_dir() else 0o644)
    print(f"Staged {len(GAMES)} games, editor and {len(files)} installers to {dest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("media", "inputs", "packages", "shots", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--esbuild", type=Path, help="Optional local esbuild binary for shared player bundles")
    parser.add_argument("--cover-encoder", type=Path, help="Optional FFmpeg binary with the libwebp encoder")
    stage(parser.parse_args())
