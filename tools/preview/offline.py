"""Build one self-contained browser game per archive before the site shares resource blocks."""
from pathlib import Path
import re
import shutil
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from digests import sha256_file

PACKER = Path(__file__).resolve().parents[2] / "portable/standalone.py"


def pack(game, target, downloads):
    """Process only a disposable, validated staging directory. Never edit the SDK build."""
    source = target / "offline.html"
    if source.exists() or source.is_symlink():
        raise ValueError(f"Unexpected standalone file in {target}")
    if not re.fullmatch(r"[A-Za-z0-9-]+", game.cover):
        raise ValueError(f"Invalid cover identifier for {game.project}")
    downloads.mkdir(exist_ok=True)
    archive = downloads / game.archive
    checksum = downloads / (game.archive + ".sha256")
    member = game.member
    try:
        subprocess.run([sys.executable, "-B", PACKER, target], check=True, timeout=120)
        write_zip(source, archive, member)
    finally:
        source.unlink(missing_ok=True)
    digest = sha256_file(archive).hexdigest()
    with checksum.open("x", encoding="ascii", newline="\n") as out:
        out.write(f"{digest}  {archive.name}\n")
    return archive.stat().st_size


def write_zip(source, path, filename):
    """Use reproducible metadata and confirm that the only member matches the HTML byte for byte."""
    info = ZipInfo(filename)
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    info.compress_type = ZIP_DEFLATED
    with ZipFile(path, "x") as package:
        with source.open("rb") as src, package.open(info, "w") as dst:
            shutil.copyfileobj(src, dst, 256 * 1024)
    with ZipFile(path) as package:
        if package.namelist() != [filename] or package.getinfo(filename).file_size != source.stat().st_size:
            raise ValueError(f"Unexpected offline package {path.name}")
        with source.open("rb") as src, package.open(filename) as dst:
            for block in iter(lambda: src.read(256 * 1024), b""):
                if dst.read(len(block)) != block:
                    raise ValueError(f"Offline game differs from {source}")
            if dst.read(1):
                raise ValueError(f"Unexpected trailing content in {path.name}")
