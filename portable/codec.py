"""Compile the upstream mesh codecs without linking a C++ runtime."""
import os
from pathlib import Path
import shutil

SOURCES = ("indexcodec.cpp", "vertexcodec.cpp", "vertexfilter.cpp")


def directory(installed, configured, fallback):
    candidates = [installed / "meshoptimizer", *(Path(p) for p in configured[5:6] if p),
                  fallback / "meshoptimizer-src/src"]
    if os.environ.get("TENON_MESHOPTIMIZER_DIR"):
        candidates = [Path(os.environ["TENON_MESHOPTIMIZER_DIR"]).resolve()]
    for base in candidates:
        if all((base / name).is_file() for name in (*SOURCES, "meshoptimizer.h")):
            return base
    raise ValueError("Cannot find meshoptimizer codecs. Set TENON_MESHOPTIMIZER_DIR to its src directory")


def compiler(target, cc, common, tool):
    if target == "wasm32-wasi":
        command = cc
    elif target == "linux-arm64":
        import arm64
        command = arm64.cxx(tool)
    elif target == "windows-x64":
        if "TENON_WIN_CXX" in os.environ or shutil.which("x86_64-w64-mingw32-g++"):
            command = [tool("TENON_WIN_CXX", "x86_64-w64-mingw32-g++")]
        else:
            command = [tool("TENON_CLANG", "clang-18"), "--target=x86_64-w64-mingw32", "--sysroot=/usr"]
    else:
        command = [tool("CXX", "c++")]
    return command + [arg for arg in common if arg != "-std=gnu17"] + [
        "-std=c++17", "-fno-exceptions", "-fno-rtti", "-nostdinc++", "-DNDEBUG",
        "-DMESHOPTIMIZER_NO_WRAPPERS", "-DMESHOPTIMIZER_NO_SIMD",
    ]
