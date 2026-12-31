"""Copy the exact developer-selected x64 Live adapter without loading host code."""
from hashlib import sha256
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys

MODULES = {
    "desktop": ("TENON_PACKAGE_NGX_LINUX", "libtenon_ngx.so"),
    "linux": ("TENON_LIVE_NGX_LINUX", "libtenon_ngx.so"),
    "windows": ("TENON_LIVE_NGX_WINDOWS", "tenon_ngx.dll"),
}
RECEIPT = ".tenon-ngx.sha256"


def machine(data, target):
    if target == "linux":
        return data[:6] == b"\x7fELF\x02\x01" and data[16:20] == b"\x03\x00\x3e\x00"
    if data[:2] != b"MZ" or len(data) < 64:
        return False
    offset = struct.unpack_from("<I", data, 60)[0]
    header = data[offset:offset + 26]
    return (len(header) == 26 and header[:6] == b"PE\x00\x00\x64\x86" and
            header[24:] == b"\x0b\x02" and header[23] & 0x20)


def exported(path, target):
    """Inspect the linked export table without loading the selected adapter into the host."""
    env = dict(os.environ, LC_ALL="C")
    if target == "linux":
        tool = shutil.which("nm") or shutil.which("llvm-nm")
        args = [tool, "-D", "--defined-only", "--format=posix", path]
    else:
        tool = shutil.which("x86_64-w64-mingw32-objdump") or shutil.which("objdump")
        args = [tool, "-p", path]
    if not tool:
        raise ValueError("Missing binutils for Live adapter inspection")
    try:
        result = subprocess.run(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10)
    except subprocess.TimeoutExpired as exc:
        raise ValueError("Timed out inspecting the Live adapter export table") from exc
    if result.returncode:
        return False
    if target == "linux":
        return bool(re.search(rb"(?m)^tenon_ngx_live(?:@@[^ ]+)? [TW] ", result.stdout))
    table = result.stdout.partition(b"[Ordinal/Name Pointer] Table")[2].lstrip().split(b"\n\n", 1)[0]
    return bool(re.search(rb"(?m)^[ \t]*\[\s*\d+\]\s+tenon_ngx_live[ \t]*$", table))


def read(path, target):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 64 << 20:
        raise ValueError(f"Expected a regular Live adapter of at most 64 MiB at {path}")
    data = path.read_bytes()
    if not machine(data, target) or b"tenon_ngx_live\0" not in data or not exported(path, target):
        raise ValueError(f"Expected a Tenon Live {target} x64 adapter at {path}")
    return data


def select(target, vulkan):
    if target not in MODULES:
        return None
    key = MODULES[target][0]
    source = os.getenv(key)
    if not source:
        return None
    if not vulkan:
        raise ValueError(f"{key} requires a Vulkan-enabled export")
    path = Path(source)
    if not path.is_absolute():
        raise ValueError(f"{key} must be an absolute path")
    return read(path, "linux" if target == "desktop" else target)


def stamp(data):
    return sha256(data).hexdigest() + "\n"


def managed(path, receipt):
    if receipt.is_symlink() or path.is_symlink():
        raise ValueError(f"Symbolic link in Live adapter output at {path.parent}")
    if not receipt.exists():
        return False
    if not receipt.is_file() or receipt.stat().st_size != 65:
        raise ValueError(f"Invalid Live adapter receipt {receipt}")
    if path.exists() and (not path.is_file() or path.stat().st_size > 64 << 20 or
                          stamp(path.read_bytes()) != receipt.read_text("ascii")):
        raise ValueError(f"Manually changed Live adapter at {path}. Move it before rebuilding.")
    return True


def stage(target, data, out, build):
    """Only remove a stale adapter that still matches our previous output."""
    if target not in MODULES:
        return
    name = MODULES[target][1]
    path, receipt = build / name, build / RECEIPT
    owned = managed(path, receipt)
    if data is None:
        if owned:
            path.unlink(missing_ok=True)
            receipt.unlink()
        return
    if not owned and path.exists():
        raise ValueError(f"Refusing to replace a manually installed adapter at {path}")
    (out / name).write_bytes(data)
    (out / RECEIPT).write_text(stamp(data), "ascii")


def notice_data():
    """Preserve the developer's exact UTF-8 notice, including its line endings."""
    value = os.getenv("TENON_LIVE_NGX_NOTICE")
    if not value:
        return None
    source = Path(value)
    if (not source.is_absolute() or source.is_symlink() or
            not source.is_file() or source.stat().st_size > 1 << 20):
        raise ValueError("Expected the absolute path to a local UTF-8 notice of at most 1 MiB")
    data = source.read_bytes()
    data.decode("utf-8")
    return data


def package(target, root, dest, licenses):
    """Package only a freshly selected adapter with a matching build receipt."""
    target = "linux" if target == "linux-live" else target
    data = select(target, True)
    if data is None:
        return
    name = MODULES[target][1]
    path = root / name
    if target != "desktop" and (root.is_symlink() or not managed(path, root / RECEIPT) or
                                not path.is_file() or read(path, target) != data):
        raise ValueError(f"Rebuild with the selected {target} Live adapter before packaging")
    notice = notice_data()
    with (dest / name).open("xb") as output:
        output.write(data)
    if notice is not None:
        licenses.mkdir(parents=True, exist_ok=True)
        with (licenses / "NGX.txt").open("xb") as output:
            output.write(notice)


if __name__ == "__main__":
    try:
        package(sys.argv[1], *(Path(arg) for arg in sys.argv[2:]))
    except (OSError, ValueError) as error:
        sys.exit(f"Tenon Live adapter error: {error}")
