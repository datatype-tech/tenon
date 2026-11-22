#!/usr/bin/env python3
"""Bootstrap the pinned Linux x86-64 dependency stack and verify the engine."""

import argparse
import fcntl
import platform
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run(*arguments):
    print("+ " + " ".join(str(argument) for argument in arguments), flush=True)
    subprocess.run([str(argument) for argument in arguments], cwd=ROOT, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jobs", type=int, default=2, choices=range(1, 9))
    args = parser.parse_args()
    if sys.platform != "linux" or platform.machine().lower() not in ("x86_64", "amd64"):
        parser.error("the current dependency bootstrap supports native Linux x86-64")
    for tool in ("cmake", "ninja", "make", "cc", "c++", "perl", "curl", "pkg-config"):
        if shutil.which(tool) is None:
            parser.error(f"missing build tool: {tool}; see README.md")
    work = ROOT / "build-deps"
    work.mkdir(exist_ok=True)
    with (work / "setup.lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            parser.error("another dependency setup is running")
        run(sys.executable, "tools/fetch_dependencies.py")
        run(sys.executable, "tools/build_openssl.py", "--jobs", args.jobs)
        run(sys.executable, "tools/build_oidn.py")

        # Steam Audio needs a real PIC zlib before the main project can configure.
        # Bootstrap the same locked zlib source into a small independent prefix.
        zlib_build = work / "zlib"
        zlib_prefix = ROOT / "third_party/install/linux-x86_64/zlib"
        run("cmake", "-S", "third_party/zlib", "-B", zlib_build, "-G", "Ninja",
            "-DCMAKE_BUILD_TYPE=Release", "-DCMAKE_POSITION_INDEPENDENT_CODE=ON",
            f"-DCMAKE_INSTALL_PREFIX={zlib_prefix}", "-DCMAKE_INSTALL_LIBDIR=lib",
            "-DZLIB_BUILD_STATIC=ON", "-DZLIB_BUILD_SHARED=OFF",
            "-DZLIB_BUILD_TESTING=OFF", "-DZLIB_INSTALL=ON")
        run("cmake", "--build", zlib_build, "--parallel", args.jobs)
        run("cmake", "--install", zlib_build)
        run(sys.executable, "tools/build_steam_audio.py", "--jobs", 1,
            "--zlib-library", zlib_prefix / "lib/libz.a",
            "--zlib-include-dir", zlib_prefix / "include")

        run("cmake", "-S", ".", "-B", "build-release", "-G", "Ninja",
            "-DCMAKE_BUILD_TYPE=Release")
        run("cmake", "--build", "build-release", "--parallel", args.jobs)
        run("ctest", "--test-dir", "build-release", "--output-on-failure")
        run(ROOT / "build-release/tenon")
        print("Ready: dependency sources in third_party/; libraries in build-release/lib/Release/", flush=True)


if __name__ == "__main__":
    main()
