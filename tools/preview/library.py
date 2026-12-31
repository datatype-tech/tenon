"""Bundle the verified single-file games with a fully local, bilingual launcher."""
import argparse
import os
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED

from catalog import GAMES, LIBRARY
from check_offline import check
from digests import sha256_file
from portal import collection

PREFIX = "Tenon-Arcade/"
ART = ("mark.svg", "arcade.css", "compact.css", *(g.image for g in GAMES))
PAGES = ("index.html", "en.html")


def files():
    """Keep one copy of the HTML per game, shared between both language choices."""
    return (*PAGES, *("assets/" + name for name in ART), *("games/" + game.member for game in GAMES))


@contextmanager
def content(root, path):
    """Read a catalog entry from the prepared site or its per-game ZIP."""
    if path in PAGES:
        with BytesIO(collection(english=path == "en.html", offline=True).encode()) as source:
            yield source
    elif path.startswith("assets/"):
        asset = root / path.removeprefix("assets/")
        if not asset.is_file() or asset.is_symlink():
            raise ValueError(f"Missing offline artwork or style {path}")
        with asset.open("rb") as source:
            yield source
    else:
        game = next(g for g in GAMES if "games/" + g.member == path)
        with ZipFile(root / "downloads" / game.archive) as z, z.open(game.member) as source:
            yield source


def verify(root, archive):
    """Match every byte against its input and reject extras, aliases or non-regular files."""
    with ZipFile(archive) as z:
        if z.namelist() != [PREFIX + path for path in files()]:
            raise ValueError(f"Unexpected members in {archive.name}")
        for path in files():
            info = z.getinfo(PREFIX + path)
            if (info.external_attr >> 16) != 0o100644 or not 0 < info.file_size <= 256 << 20:
                raise ValueError(f"Invalid entry {path}")
            with z.open(info) as actual, content(root, path) as expected:
                while True:
                    block = expected.read(256 * 1024)
                    if actual.read(len(block) or 1) != block:
                        raise ValueError(f"Changed offline library entry {path}")
                    if not block:
                        break


def audit(root, archive, play=False):
    """Check the exact catalog and optionally follow both language paths without network access."""
    checksum = archive.with_suffix(".zip.sha256")
    if archive.is_symlink() or checksum.is_symlink() or not archive.is_file() or not checksum.is_file():
        raise ValueError("Missing offline collection or checksum")
    if checksum.read_bytes() != (sha256_file(archive).hexdigest() + "  " + archive.name + "\n").encode():
        raise ValueError("Wrong collection checksum")
    verify(root, archive)
    if not play:
        return
    with TemporaryDirectory(prefix="Tenon 离线 ") as temp, ZipFile(archive) as package:
        for name in files():
            if name.startswith("games/") and name not in ("games/Tenon-Meridian.html", "games/Tenon-Flux.html"):
                continue
            package.extract(PREFIX + name, temp)
        script = Path(__file__).resolve().parents[2] / "tests/portable/offline_library.mjs"
        subprocess.run(["node", script, Path(temp) / PREFIX, os.getenv("TENON_EDITOR_SHOTS", "")],
                       check=True, timeout=220)


def bundle(root, target):
    """Publish a complete pair of local files without replacing prior downloads."""
    checksum = target.with_suffix(target.suffix + ".sha256")
    if target.suffix != ".zip" or any(p.exists() or p.is_symlink() for p in (target, checksum)):
        raise ValueError("Choose a new ZIP filename and checksum")
    for game in GAMES:
        check(root / "downloads", game)
    with TemporaryDirectory(dir=target.parent, prefix="tenon-arcade-") as temp:
        archive = Path(temp) / target.name
        with ZipFile(archive, "x") as z:
            for name in files():
                info = ZipInfo(PREFIX + name)
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                info.compress_type = ZIP_STORED if name.endswith(".png") else ZIP_DEFLATED
                with content(root, name) as source, z.open(info, "w") as output:
                    shutil.copyfileobj(source, output, 256 * 1024)
        verify(root, archive)
        receipt = archive.with_suffix(".zip.sha256")
        receipt.write_text(f"{sha256_file(archive).hexdigest()}  {archive.name}\n", encoding="ascii")
        os.link(archive, target)
        try:
            os.link(receipt, checksum)
        except OSError:
            target.unlink()
            raise
    return target.stat().st_size


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("-o", "--output", type=Path, default=Path(LIBRARY))
    args = parser.parse_args()
    print(f"{bundle(args.site, args.output)} bytes, {len(GAMES)} offline games")
