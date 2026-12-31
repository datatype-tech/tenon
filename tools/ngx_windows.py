"""Build an optional x64 NGX module without changing the MinGW player toolchain."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[1]
SYSTEM = ("kernel32", "advapi32", "shlwapi", "version", "user32", "uuid", "wintrust", "crypt32",
          "shell32", "psapi", "ole32", "oleaut32", "ucrtbase", "dxguid")


def require(path):
    """Resolve build inputs before creating any output."""
    if not path.is_file():
        raise ValueError(f"Missing {path}")
    return path.resolve()


def build(options):
    """Link only the SDK import code into the adapter. Feature DLLs remain external."""
    sdk = options.sdk.resolve()
    library = require(sdk / "lib/Windows_x86_64/x64/nvsdk_ngx_d.lib")
    headers = options.vulkan.resolve()
    require(headers / "vulkan/vulkan.h")
    require(headers / "vulkan/vulkan_core.h")
    require(sdk / "include/nvsdk_ngx_helpers_dlssd_vk.h")
    require(sdk / "include/nvsdk_ngx_helpers_dlssg_vk.h")
    runtime = [require(options.msvc / name) for name in ("msvcrt.lib", "vcruntime.lib", "msvcprt.lib")]
    version = (ROOT / "bid.mod").read_text(encoding="utf-8").strip().split()[-1]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Invalid Tenon version")
    libs = []
    for name in SYSTEM:
        key = f"lib{name}.a"
        path = subprocess.check_output([options.cc, "-print-file-name=" + key], text=True).strip()
        libs.append(require(Path(path)))
    out = options.output.resolve()
    if out.suffix.lower() != ".dll":
        raise ValueError("Expected a .dll output")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="ngx-", dir=out.parent) as tmp:
        work = Path(tmp)
        dll = work / "tenon_ngx.dll"
        obj = work / "adapter.obj"
        # The module links against the MSVC runtime, which provides native fprintf.
        subprocess.run([options.cc, "-std=c17", "-O2", "-Wall", "-Wextra", "-Werror", "-c",
                        "-D__USE_MINGW_ANSI_STDIO=0",
                        ROOT / "native/render/ngx/live.c", "-isystem", headers, "-isystem", sdk / "include",
                        f'-DTENON_NGX_ID="{options.project_id}"', f'-DTENON_SDK_VERSION="{version}"',
                        "-o", obj], cwd=work, check=True)
        generation = work / "generation.obj"
        subprocess.run([options.cxx, "--target=x86_64-w64-windows-gnu", "-std=c++17", "-O2",
                        "-Wall", "-Wextra", "-Werror", "-fno-rtti", "-fno-exceptions", "-c",
                        ROOT / "native/render/ngx/generation.cpp", "-isystem", headers,
                        "-isystem", sdk / "include", "-o", generation], cwd=work, check=True)
        subprocess.run([options.link, "/dll", "/nodefaultlib", "/Brepro", "/dynamicbase", "/nxcompat",
                        "/highentropyva", "/out:tenon_ngx.dll", obj, generation, library, *libs, *runtime],
                       cwd=work, check=True)
        dll.replace(out)
    print("Tenon NGX x64", out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, required=True, help="Root of the Windows x64 DLSS SDK")
    parser.add_argument("--msvc", type=Path, required=True, help="MSVC lib/x64 directory")
    parser.add_argument("--vulkan", type=Path, required=True, help="Vulkan-Headers include directory")
    parser.add_argument("--project-id", required=True, type=uuid.UUID, help="NGX application UUID")
    parser.add_argument("--cc", default=os.environ.get("TENON_WIN_CC", "x86_64-w64-mingw32-gcc"))
    parser.add_argument("--cxx", default=os.environ.get("TENON_WIN_CLANGXX", "clang++-18"))
    parser.add_argument("--link", default=os.environ.get("TENON_WIN_LINK", "lld-link-18"))
    parser.add_argument("-o", "--output", type=Path, default=Path("tenon_ngx.dll"))
    try:
        build(parser.parse_args())
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
