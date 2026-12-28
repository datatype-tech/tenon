"""Package sorted regular files with stable names, timestamps and permissions."""
import gzip
import os
from pathlib import Path
import tarfile
import time
import zipfile


def contents(folder, check):
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Expected a regular game package")
    for source in sorted(folder.rglob("*")):
        check()
        if source.is_symlink():
            raise ValueError(f"Unexpected link in build output {source.name}")
        if source.is_file():
            yield source, source.relative_to(folder)


def timestamp():
    # The build manifest has the actual publication time. Default archives
    # to the first DOS timestamp shared with all ZIP implementations.
    value = int(os.environ.get("SOURCE_DATE_EPOCH", "315532800"))
    if not 0 <= value <= 0xffffffff:
        raise ValueError("SOURCE_DATE_EPOCH must fit an unsigned 32-bit gzip timestamp")
    return value


def linux(folder, path, name, check, stamp):
    with path.open("xb") as file, gzip.GzipFile(
            filename="", fileobj=file, mode="wb", mtime=stamp, compresslevel=5) as compressed:
        with tarfile.open(fileobj=compressed, mode="w", dereference=True) as archive:
            for source, relative in contents(folder, check):
                info = tarfile.TarInfo((Path(name) / relative).as_posix())
                stat = source.stat()
                info.size = stat.st_size
                info.mode = 0o755 if stat.st_mode & 0o111 else 0o644
                info.mtime = stamp
                with source.open("rb") as stream:
                    archive.addfile(info, stream)


def compress(folder, out, name, target, check):
    stamp = timestamp()
    if target in ("linux", "linux-live", "linux-arm64"):
        suffix = target if target == "linux-arm64" else target + "-x86_64"
        path = out / f"{name}-{suffix}.tar.gz"
        return linux(folder, path, name, check, stamp)
    suffix = "windows-x86_64" if target == "windows" else "web"
    path = out / f"{name}-{suffix}.zip"
    date = time.gmtime(max(stamp, 315532800))[:6]
    with zipfile.ZipFile(path, "x") as archive:
        for source, relative in contents(folder, check):
            # Keep the web entry point at the root for static hosting.
            dest = relative if target == "web" else Path(name) / relative
            info = zipfile.ZipInfo(dest.as_posix(), date)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o100755 if dest.suffix == ".exe" else 0o100644) << 16
            info.file_size = source.stat().st_size
            with source.open("rb") as stream, archive.open(info, mode="w") as member:
                for block in iter(lambda: stream.read(1048576), b""):
                    check()
                    member.write(block)
