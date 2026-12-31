"""Atomic compiler records. Both local and shared readers verify the bytes they actually copy."""
import hashlib
import os
from pathlib import Path
import stat
import tempfile

NAMESPACE = "tenon-build-v1"
BLOCK = 262144


def shared_root():
    value = os.getenv("TENON_SHARED_CACHE")
    if not value:
        return None
    path = Path(value)
    if not path.is_absolute() or path.is_symlink() or (path / NAMESPACE).is_symlink():
        raise ValueError("TENON_SHARED_CACHE requires an absolute directory without a linked cache")
    return path / NAMESPACE


def readonly():
    return os.getenv("TENON_CACHE_READ_ONLY") == "1"


def entry(root, name, key):
    address = hashlib.sha256(name.encode() + b"\0" + key).digest()
    return root / address.hex()[:2] / (address.hex() + ".bin"), address


def readable(file):
    try:
        return stat.S_ISREG(file.lstat().st_mode) and not file.parent.is_symlink()
    except FileNotFoundError:
        return False


def transfer(src, dst=None):
    digest = hashlib.sha256()
    for chunk in iter(lambda: src.read(BLOCK), b""):
        digest.update(chunk)
        if dst:
            dst.write(chunk)
    return digest.digest()


def restore(file, key, output=None):
    if not readable(file):
        return False
    try:
        handle = file.open("rb")
    except FileNotFoundError:
        return False
    with handle:
        if handle.read(32) != key:
            return False
        expected = handle.read(32)
        if len(expected) != 32 or not handle.peek(1):
            return False
        if output is None:
            return transfer(handle) == expected
        with output.open("wb") as dst:
            actual = transfer(handle, dst)
        if expected == actual:
            return True
    output.unlink(missing_ok=True)
    return False


def store(file, key, output):
    """Write within the destination filesystem, including when a mount hosts the second tier."""
    if file.parent.is_symlink() or file.is_symlink():
        raise ValueError(f"Expected a regular cache path at {file}")
    file.parent.mkdir(exist_ok=True, parents=True)
    temp = None
    try:
        with output.open("rb") as src, tempfile.NamedTemporaryFile(
                dir=file.parent, prefix=".tenon-write-", delete=False) as dst:
            temp = Path(dst.name)
            dst.write(key)
            dst.write(bytes(32))
            checksum = transfer(src, dst)
            dst.seek(32)
            dst.write(checksum)
        temp.replace(file)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)
