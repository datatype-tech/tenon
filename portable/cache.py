"""One verified compiler result per configuration, local to the project."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess


def digest(file):
    h = hashlib.sha256()
    for chunk in iter(lambda: file.read(262144), b""):
        h.update(chunk)
    return h.digest()


def content(path):
    with path.open("rb") as f:
        return digest(f)


def signature(tool, flags):
    args = [str(tool.resolve()), *map(str, flags)]
    key = hashlib.sha256(repr(args).encode())
    key.update(content(tool))
    key.update(subprocess.check_output([tool, "--version"]))
    return key


def bid_key(tool, flags, root):
    # Resolve the original game and platform SDK *after* overlaying the
    # player. The temporary prefix changes for every build, so strip it.
    key = signature(tool, flags)
    paths = subprocess.check_output([tool, "deps", root], text=True).splitlines()
    if not paths:
        raise ValueError("Empty Bid dependency list")
    for path in [*paths, root / "bid.mod", root / ".tenon/sdk/bid.mod"]:
        file = Path(path)
        name = file.relative_to(root) if file.is_relative_to(root) else file
        key.update(str(name).encode() + b"\0")
        key.update(content(file))
    return key.digest()


def checked_directory(build, target):
    root = build / ".tenon-objects"
    dest = root / target
    for p in (root, dest):
        if p.is_symlink():
            raise ValueError(f"Expected a local build directory at {p}")
        p.mkdir(exist_ok=True)
    return dest


def cached(cache, name, work, output, fingerprint, compile_one):
    if os.environ.get("TENON_NO_CACHE") == "1":
        compile_one()
        return
    key = fingerprint()
    file = cache / (name + ".bin")
    # The single atomic record is valid only for this exact invocation.
    # A simultaneous build can replace the name without changing our fd.
    if not file.is_symlink() and file.is_file():
        with file.open("rb") as old:
            if old.read(32) == key and old.read(32) == digest(old):
                old.seek(64)
                with output.open("wb") as dst:
                    shutil.copyfileobj(old, dst)
                print(f"Tenon  cached {name}", flush=True)
                return
    compile_one()
    temp = work / ("cache-" + name)
    with output.open("rb") as src, temp.open("wb") as dst:
        dst.write(key)
        dst.write(digest(src))
        src.seek(0)
        shutil.copyfileobj(src, dst)
    temp.replace(file)
