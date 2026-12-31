"""Stage the optional game library tools from local source and packaging dependencies."""
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
import sys
from zipfile import ZipFile

TOOLS = Path(__file__).resolve().parents[1]
NOTICES = ("Go.txt", "Vulkan-Headers/LICENSE.md", "Vulkan-Headers/LICENSES/Apache-2.0.txt",
           "Vulkan-Headers/LICENSES/MIT.txt")


@dataclass
class Companions:
    """Only a game library build receives the companion executables and offline viewer."""
    installed: Path
    shell: Path
    builder_digest: str = ""


def unpack(archive, target, platform):
    """Extract the known launcher and license set, excluding vendor SDKs and runtime modules."""
    name = "TenonDLSS.exe" if platform == "windows" else "TenonDLSS"
    files = [name, "README.md", "LICENSE.txt", *("Notices/" + item for item in NOTICES)]
    with ZipFile(archive) as bundle:
        if sorted(bundle.namelist()) != sorted("Tenon DLSS/" + file for file in files):
            raise ValueError("Unexpected DLSS tool contents")
        for file in files:
            dest = target / file
            dest.parent.mkdir(parents=True, exist_ok=True)
            with bundle.open("Tenon DLSS/" + file) as src, dest.open("xb") as out:
                shutil.copyfileobj(src, out)
            dest.chmod(0o755 if file == name else 0o644)
    return sha256((target / name).read_bytes()).hexdigest()


def prepare(work, platform, vulkan=None, esbuild=None):
    """Build the optional helpers locally. Neither step requires an NVIDIA project identifier."""
    if not vulkan and not esbuild:
        return None
    result = Companions(work / "tools", work / "reader")
    result.installed.mkdir()
    if vulkan:
        archive = work / "adapter.zip"
        subprocess.run([sys.executable, "-B", TOOLS / "adapter/package.py", "--vulkan", vulkan,
                        "--platform", platform, "--output", archive], check=True)
        result.builder_digest = unpack(archive, result.installed, platform)
    if esbuild:
        standalone = result.installed / "Tenon-Frame-Review.html"
        subprocess.run([sys.executable, "-B", TOOLS / "editor/frame_review.py", "--esbuild", esbuild,
                        "--library", result.shell, "-o", standalone], check=True)
    return result
