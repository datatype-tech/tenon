"""Build the Live NGX adapter from an installed x64 desktop SDK without rebuilding the engine."""
import argparse
import os
from pathlib import Path
import platform
import re
import subprocess
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[1]


def build(args):
    """Compile in isolation and publish only a fully linked adapter."""
    if platform.system() != "Linux" or platform.machine() not in ("x86_64", "amd64"):
        raise ValueError("Linux x86-64 is required")
    sdk = args.sdk.resolve()
    headers = args.vulkan.resolve()
    archive = sdk/"lib/Linux_x86_64/libnvsdk_ngx.a"
    for path in (archive, headers/"vulkan/vulkan.h", headers/"vulkan/vulkan_core.h", sdk/"include/nvsdk_ngx_helpers_dlssg_vk.h",
                 sdk/"include/nvsdk_ngx_helpers_dlssd_vk.h"):
        if not path.is_file():
            raise ValueError(f"Missing {path}")
    version = (ROOT / "bid.mod").read_text(encoding="utf-8").strip().split()[-1]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Invalid Tenon version")
    out = args.output.resolve()
    if out.suffix != ".so":
        raise ValueError("Expected a .so output")
    out.parent.mkdir(parents=True, exist_ok=True)
    sources = ROOT / "native/render/ngx"
    common = ["-O2", "-fPIC", "-fvisibility=hidden", "-Wall", "-Wextra", "-Werror",
              "-isystem", headers, "-isystem", sdk/"include"]
    with tempfile.TemporaryDirectory(prefix="ngx-", dir=out.parent) as tmp:
        work = Path(tmp)
        lib = work / "libtenon_ngx.so"
        subprocess.run([args.cc, "-std=c17", *common, f'-DTENON_NGX_ID="{args.project_id}"',
                        f'-DTENON_SDK_VERSION="{version}"', "-c", sources/"live.c", "-o", "live.o"],
                       cwd=work, check=True)
        subprocess.run([args.cxx, "-std=c++17", *common, "-c", sources/"generation.cpp", "-o", "fg.o"],
                       cwd=work, check=True)
        subprocess.run([args.cxx, "-shared", "-Wl,--exclude-libs,ALL", "-Wl,-z,defs", "-Wl,-z,relro,-z,now",
                        "-Wl,-soname,libtenon_ngx.so", "live.o", "fg.o", archive, "-ldl", "-o", lib],
                       cwd=work, check=True)
        lib.replace(out)
    print("Tenon NGX x64", out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, required=True, help="Root of the Linux x64 DLSS SDK")
    parser.add_argument("--vulkan", type=Path, required=True, help="Vulkan-Headers include directory")
    parser.add_argument("--project-id", required=True, type=uuid.UUID, help="NGX application UUID")
    parser.add_argument("--cc", default=os.getenv("CC", "cc"))
    parser.add_argument("--cxx", default=os.getenv("CXX", "c++"))
    parser.add_argument("-o", "--output", type=Path, default=Path("libtenon_ngx.so"))
    try:
        build(parser.parse_args())
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
