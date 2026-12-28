"""Linux AArch64 toolchain and optional user-mode execution."""
import os
from pathlib import Path
import platform
import shutil
import sys


def native():
    return platform.machine().lower() in ("arm64", "aarch64")


def configure(compiler, tool):
    if "TENON_ARM64_BUILD" in os.environ:
        arm = Path(os.environ["TENON_ARM64_BUILD"]).resolve()
        compiler.lib = arm / "lib"
        if (arm / "share/tenon/portable/lib").is_dir():
            compiler.lib = arm / "share/tenon/portable/lib"
    marker = compiler.lib / "tenon.portable-target"
    if not marker.is_file() or marker.read_text() != "linux-arm64":
        raise ValueError("Use the ARM64 SDK or set TENON_ARM64_BUILD to an ARM64 CMake build or install prefix")
    compiler.cc = [tool("TENON_ARM64_CC", os.getenv("CC", "cc") if native() else "aarch64-linux-gnu-gcc")]
    compiler.target = "linux"


def cxx(tool):
    if native():
        return [tool("TENON_ARM64_CXX", os.getenv("CXX", "c++"))]
    if "TENON_ARM64_CXX" in os.environ or shutil.which("aarch64-linux-gnu-g++"):
        return [tool("TENON_ARM64_CXX", "aarch64-linux-gnu-g++")]
    return [tool("TENON_CLANG", "clang-18"), "--target=aarch64-linux-gnu"]


def network():
    if native() or "TENON_ARM64_ROOT" not in os.environ:
        return [], ["-lcurl"]
    root = Path(os.environ["TENON_ARM64_ROOT"]).resolve() / "usr"
    include = root / "include/aarch64-linux-gnu"
    lib = root / "lib/aarch64-linux-gnu"
    if not (include / "curl/curl.h").is_file() or not (lib / "libcurl.so").is_file():
        raise ValueError("TENON_ARM64_ROOT needs ARM64 libcurl development files for networked games")
    return ["-isystem", include], ["-L", lib, "-Wl,-rpath-link," + str(lib), "-lcurl"]


def launcher():
    if native():
        return []
    qemu = shutil.which(os.environ.get("TENON_QEMU", "qemu-aarch64"))
    if not qemu:
        raise ValueError("Use an ARM64 host, or install qemu-user to run an AArch64 player")
    args = [qemu, "-L", os.getenv("QEMU_LD_PREFIX", "/usr/aarch64-linux-gnu")]
    if "TENON_ARM64_ROOT" in os.environ:
        lib = Path(os.environ["TENON_ARM64_ROOT"]).resolve() / "usr/lib/aarch64-linux-gnu"
        args.extend(["-E", "LD_LIBRARY_PATH=" + str(lib)])
    return args


def validate(file):
    with file.open("rb") as stream:
        header = stream.read(20)
    if header[:6] != b"\x7fELF\x02\x01" or header[18:20] != b"\xb7\x00":
        raise ValueError("expected a little-endian ELF64 AArch64 player")


if __name__ == "__main__":
    try:
        validate(Path(sys.argv[1]))
        command = launcher() + sys.argv[1:]
        os.execv(command[0], command)
    except (OSError, ValueError) as e:
        sys.exit(f"Tenon: {e}")
