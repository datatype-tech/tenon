"""Package the offline Tenon DLSS adapter builder without any NVIDIA files."""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "tools/setup"))
from build import go_notices
from windows_icon import resource

ADAPTER = (
    "camera.hpp", "capabilities.h", "discovery.h", "frame_view.h", "generation.cpp",
    "generation.h", "inputs.h", "live.c", "live.h", "matrices.h", "memory.h", "planes.h",
    "runtime.h", "settings.h",
)


def stage(module, vulkan):
    """Use the matching adapter sources, engine logo and Khronos C headers."""
    module.mkdir()
    for source in [HERE / "go.mod", *HERE.glob("*.go")]:
        if not source.name.endswith("_test.go"):
            shutil.copyfile(source, module / source.name)
    (module / "ui").mkdir()
    (module / "kit").mkdir()
    for name in ("index.html", "style.css", "main.js", "messages.js"):
        shutil.copyfile(HERE / "ui" / name, module / "ui" / name)
    shutil.copyfile(HERE / "kit/README.txt", module / "kit/README.txt")
    art = ROOT / "artifacts"
    shutil.copyfile(art / "tenon-badge.png", module / "ui/badge.png")
    shutil.copyfile(art / "tenon-mark-dark.svg", module / "ui/mark.svg")
    src = ROOT / "native/render"
    dst = module / "kit/native/render"
    (dst / "ngx").mkdir(parents=True)
    shutil.copyfile(src / "dlss_plan.h", dst / "dlss_plan.h")
    for name in ADAPTER:
        shutil.copyfile(src / "ngx" / name, dst / "ngx" / name)
    for folder in ("vulkan", "vk_video"):
        target = module / "kit/include" / folder
        target.mkdir(parents=True)
        headers = list((vulkan / "include" / folder).glob("*.h"))
        if not headers:
            raise ValueError(f"Missing Vulkan headers in {folder}")
        for source in headers:
            shutil.copyfile(source, target / source.name)


def add(bundle, name, src, mode=0o644):
    """Store repeatable names, timestamps and permissions on both platforms."""
    info = ZipInfo("Tenon DLSS/" + name, (2026, 1, 1, 0, 0, 0))
    info.create_system = 3
    info.external_attr = (0o100000 | mode) << 16
    bundle.writestr(info, src.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)


def build(work, vulkan, platform, output, version):
    """Publish a launcher and notices. SDK files are selected by the user at run time."""
    module = work / "module"
    stage(module, vulkan)
    flags = "-s -w -buildid= -X main.version=" + version
    name = "TenonDLSS"
    if platform == "windows":
        name += ".exe"
        flags += " -H=windowsgui"
        resource(module, ROOT / "artifacts/tenon-mark-dark.svg", version, description="Tenon DLSS Builder")
    binary = work / name
    env = dict(os.environ, GOOS=platform, GOARCH="amd64", CGO_ENABLED="0", GOTOOLCHAIN="local", GOPROXY="off")
    subprocess.run(["go", "build", "-trimpath", "-buildvcs=false", "-ldflags", flags, "-o", binary, "."],
                   cwd=module, env=env, check=True)
    archive = work / "release.zip"
    with ZipFile(archive, "x") as bundle:
        add(bundle, name, binary, 0o755)
        add(bundle, "README.md", HERE / "README.md")
        add(bundle, "LICENSE.txt", ROOT / "LICENSE")
        add(bundle, "Notices/Go.txt", go_notices())
        for license_name in ("LICENSE.md", "LICENSES/Apache-2.0.txt", "LICENSES/MIT.txt"):
            add(bundle, "Notices/Vulkan-Headers/" + license_name, vulkan / license_name)
    with ZipFile(archive) as bundle:
        if bundle.testzip() is not None:
            raise ValueError("Invalid archive")
    digest = sha256(archive.read_bytes()).hexdigest()
    archive.replace(output)
    output.with_suffix(".zip.sha256").write_text(f"{digest}  {output.name}\n", encoding="utf-8")
    print(platform, output, digest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vulkan", type=Path, required=True, help="Khronos Vulkan-Headers checkout")
    parser.add_argument("--platform", choices=("windows", "linux"), required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    version = (ROOT / "bid.mod").read_text(encoding="utf-8").strip().split()[-1]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version) or args.output.suffix != ".zip":
        parser.error("Expected a valid Tenon version and .zip output")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent, prefix="tenon-dlss-") as folder:
        build(Path(folder).resolve(), args.vulkan, args.platform, args.output, version)


if __name__ == "__main__":
    main()
