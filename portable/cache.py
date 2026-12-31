"""Reuse local compiler results and optionally a trusted content-addressed store."""
import hashlib
import os
from pathlib import Path
import subprocess
import sys

from cache_store import entry, readonly, restore, shared_root, store, transfer as digest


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


def cached(cache, name, work, output, fingerprint, compile_one, *, quiet=False):
    """Materialize a verified object in the build directory before handing it to the linker."""
    if os.environ.get("TENON_NO_CACHE") == "1":
        compile_one()
        return "built"
    key = fingerprint()
    file = cache / (name + ".bin")
    if restore(file, key, output):
        if not quiet:
            print(f"Tenon  cached {name}", flush=True)
        return "local"
    root = shared_root()
    write_back = root is not None and not readonly()
    if root is not None:
        shared, address = entry(root, cache.name + "/" + name, key)
        try:
            hit = restore(shared, address, output)
        except OSError as exc:
            print(f"Tenon  cache read failed for {name}: {exc}", file=sys.stderr)
            hit = write_back = False
        if hit:
            store(file, key, output)
            if write_back:
                try:
                    os.utime(shared, follow_symlinks=False)
                except OSError:
                    pass
            if not quiet:
                print(f"Tenon  cached {name} (shared)", flush=True)
            return "shared"
    compile_one()
    store(file, key, output)
    if write_back:
        try:
            store(shared, address, output)
        except (OSError, ValueError) as exc:
            print(f"Tenon  cache write failed for {name}: {exc}", file=sys.stderr)
    return "built"
