"""Verify a staged offline game, optionally playing it from disk in an offline Chromium session."""
import argparse
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from catalog import GAMES
from digests import sha256_file

GALLERY = Path(__file__).resolve().parents[2] / "tests/portable/gallery.mjs"


def check(folder, game, play=False):
    """Validate the exact top-level filename and digest before extracting to an isolated path."""
    archive = folder / game.archive
    checksum = archive.with_suffix(".zip.sha256")
    expected = game.member
    if archive.is_symlink() or checksum.is_symlink() or not archive.is_file() or not checksum.is_file():
        raise ValueError(f"Missing offline archive or checksum for {game.project}")
    if checksum.read_bytes() != (sha256_file(archive).hexdigest() + "  " + game.archive + "\n").encode():
        raise ValueError(f"Wrong offline checksum for {game.project}")
    with ZipFile(archive) as package:
        if package.namelist() != [expected]:
            raise ValueError(f"Unexpected members in {archive.name}")
        info = package.getinfo(expected)
        if (info.external_attr >> 16 != 0o100644 or info.compress_type != ZIP_DEFLATED
                or not 0 < info.file_size <= 256 << 20):
            raise ValueError(f"Unexpected offline member in {archive.name}")
        if not play:
            if package.testzip() is not None:
                raise ValueError(f"Damaged game in {archive.name}")
            return
        with TemporaryDirectory(prefix="Tenon 离线 ") as tmp:
            target = Path(tmp) / expected
            with package.open(info) as src, target.open("xb") as dst:
                shutil.copyfileobj(src, dst, 256 * 1024)
            subprocess.run(["node", GALLERY, target.as_uri(), game.project], check=True, timeout=340)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("downloads", type=Path)
    parser.add_argument("--play", action="store_true")
    parser.add_argument("--game", choices=[game.project for game in GAMES])
    args = parser.parse_args()
    if not args.game:
        import library
        archive = args.downloads / library.LIBRARY
        if archive.exists() or archive.with_suffix(".zip.sha256").exists():
            library.audit(args.downloads.parent, archive, args.play)
            print("Verified offline library", flush=True)
    for entry in GAMES:
        if not args.game or args.game == entry.project:
            check(args.downloads, entry, args.play)
            print(f"Verified {entry.archive}", flush=True)
