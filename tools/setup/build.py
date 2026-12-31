"""Build a self-contained Tenon setup executable from an installed Linux SDK and native games."""
from hashlib import sha256
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from companions import prepare
from payload import ART, GAMES, ROOT, VERSION, Payload
from windows_icon import resource

HERE = Path(__file__).resolve().parent


def compose_library(module):
    """Embed the four independent dialogs in the library page without extra startup requests."""
    page = module / "ui/arcade.html"
    source = page.read_text(encoding="utf-8")
    slot = '  <template id="libraryDialogs"></template>\n'
    if source.count(slot) != 1:
        raise ValueError("Expected one library dialog slot")
    contents = "".join((module / "dialogs" / (name + ".html")).read_text(encoding="utf-8")
                       for name in ("adapter", "device", "benchmark", "capture"))
    page.write_text(source.replace(slot, contents), encoding="utf-8")


def compile_host(work, platform, digest, helpers=None):
    """Embed only the installer front end. The file archive is streamed after the binary."""
    module = work / "src"
    shutil.copytree(HERE / "installer", module, ignore=shutil.ignore_patterns("*_test.go"))
    shutil.copyfile(ART / "tenon-mark-dark.svg", module / "ui/mark.svg")
    shutil.copyfile(ART / "tenon-badge.png", module / "ui/badge.png")
    if digest == "arcade":
        compose_library(module)
        for name in ("frame-reader.js", "zip-layout.js"):
            shutil.copyfile(ROOT / "editor/ide/web" / name, module / "ui" / name)
        (module / "ui/project-language.js").write_text("export {tr} from './device-report.js'\n", encoding="utf-8")
        for key in GAMES:
            cover = (ROOT / "guides/media/meridian.png" if key == "meridian"
                     else ROOT / "editor/ide/previews" / (key + ".png"))
            shutil.copyfile(cover, module / "ui" / ("cover-" + key + ".png"))
    flags = "-s -w -buildid= -X main.digest=" + digest
    if helpers and digest == "arcade":
        if helpers.shell.exists():
            shutil.copytree(helpers.shell, module / "ui", dirs_exist_ok=True)
        if helpers.builder_digest:
            flags += " -X main.builderDigest=" + helpers.builder_digest
    if platform == "windows":
        flags += " -H=windowsgui"
        resource(module, ART / "tenon-mark-dark.svg", VERSION)
    host = work / "program"
    subprocess.run(["go", "build", "-trimpath", "-buildvcs=false", "-ldflags", flags, "-o", host, "."],
                   cwd=module, env=dict(os.environ, CGO_ENABLED="0", GOOS=platform, GOARCH="amd64",
                                        GOTOOLCHAIN="local", GOPROXY="off"), check=True)
    return host


def build(args):
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent, prefix=".tenon-setup-") as temp:
        work = Path(temp)
        library = work / "library"
        library.mkdir()
        args.helpers = prepare(work, args.platform, getattr(args, "vulkan_headers", None), getattr(args, "esbuild", None))
        args.arcade = compile_host(library, args.platform, "arcade", args.helpers)
        args.arcade.chmod(0o755)
        payload = Payload(args)
        host = compile_host(work, args.platform, payload.digest)
        payload.append(host)
        host.chmod(0o755)
        digest = sha256()
        with host.open("rb") as stream:
            for block in iter(lambda: stream.read(1 << 20), b""):
                digest.update(block)
        print(f"{host.stat().st_size} bytes  {digest.hexdigest()}  {args.output}")
        os.replace(host, args.output)
        args.output.with_name(args.output.name + ".sha256").write_text(
            f"{digest.hexdigest()}  {args.output.name}\n")


def go_notices():
    """Find the Go toolchain notice in upstream and distribution layouts."""
    root = Path(subprocess.check_output(["go", "env", "GOROOT"], text=True).strip())
    for name in (root / "LICENSE", root.parent.parent / "share/doc/golang-1.25-go/copyright"):
        if name.is_file():
            return name
    raise ValueError("Provide Go copyright notices with --go-notices")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--platform", choices=("windows", "linux"), required=True)
    for name in ("editor", "engine", "bid", "games", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--llvm", type=Path, default=Path("/usr/lib/llvm-18/lib/libLLVM.so.18.1"))
    parser.add_argument("--llvm-notices", type=Path, default=Path("/usr/share/doc/libllvm18/copyright"))
    parser.add_argument("--go-notices", type=Path)
    parser.add_argument("--vulkan-headers", type=Path, help="Package the offline DLSS builder with the games")
    parser.add_argument("--esbuild", type=Path, help="Add the local frame viewer and offline HTML to the games")
    parser.add_argument("--flat-games", action="store_true",
                        help="Store each standalone game as one ZIP entry without sharing blocks")
    args = parser.parse_args()
    args.output = args.output.absolute()
    try:
        args.go_notices = args.go_notices or go_notices()
        build(args)
    except (ValueError, OSError, subprocess.CalledProcessError) as err:
        parser.error(str(err))


if __name__ == "__main__":
    main()
