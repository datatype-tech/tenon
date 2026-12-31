"""Compare the offline host to the exact static editor export it embeds."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import os
from pathlib import Path
import random
import runpy
import selectors
import signal
import subprocess
import sys
import tempfile
import zipfile
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
BUILDER = ROOT / "tools/editor/desktop.py"


@contextmanager
def running(command):
    proc = subprocess.Popen([*command, "--no-open", "--port", "0"], stdout=subprocess.PIPE,
                            text=True, start_new_session=True)
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(proc.stdout, selectors.EVENT_READ)
            assert selector.select(timeout=90), command
        line = proc.stdout.readline().strip()
        assert line.startswith("Tenon Editor  http://127.0.0.1:"), line
        yield line.split()[-1]
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=15)


def language(binary, site):
    """The launcher passes explicit language to the editor and keeps the origin unchanged."""
    for lang in ("zh", "en"):
        with running([*binary, "--lang", lang]) as address:
            assert address.endswith("/?lang=" + lang), address
            with urlopen(address, timeout=10) as response:
                assert response.read() == (site / "index.html").read_bytes()
    bad = subprocess.run([*binary, "--no-open", "--lang", "other"], timeout=20, capture_output=True)
    assert bad.returncode == 2 and b"--lang" in bad.stderr


def shared_assets(folder):
    """Exercise a duplicate compressed payload with different paths, offsets and ZIP headers."""
    packer = runpy.run_path(str(BUILDER))
    sample = random.Random(17).randbytes(150000)
    files = {}
    for name in ("alpha", "beta"):
        file = folder / f"{name}.zip"
        with zipfile.ZipFile(file, "w", zipfile.ZIP_DEFLATED) as package:
            package.writestr("project.txt", name)
            package.writestr(f"{name}/model.bin", sample)
            package.writestr("tail.txt", name)
        files[file.name] = file
        assert b"".join(packer["blocks"](file)) == file.read_bytes()
    packer["archive"](folder, files)
    size = (folder / "site.bin").stat().st_size
    assert len(sample) < size < len(sample) + 4096, size


def verify(site, url):
    def compare(path):
        name = path.relative_to(site).as_posix()
        with urlopen(url + name, timeout=30) as response:
            assert response.read() == path.read_bytes(), name
            if name.endswith(".wasm"):
                assert response.headers.get_content_type() == "application/wasm"
            if name.endswith(".js"):
                assert response.headers.get_content_type() == "text/javascript"
        if path.suffix == ".zip":
            with urlopen(Request(url + name, method="HEAD"), timeout=10) as response:
                assert response.headers.get_content_type() == "application/zip"
                assert not response.read() and int(response.headers["Content-Length"]) == path.stat().st_size
    for route, file in [("", "index.html"), ("?project=stage", "index.html"), ("game/", "game/index.html")]:
        with urlopen(url + route, timeout=10) as response:
            assert response.read() == (site / file).read_bytes()
            assert response.headers.get_content_type() == "text/html"
            assert response.headers["Cross-Origin-Opener-Policy"] == "same-origin"
            assert response.headers["Cross-Origin-Embedder-Policy"] == "require-corp"
        with urlopen(Request(url + route, method="HEAD"), timeout=10) as response:
            assert not response.read() and int(response.headers["Content-Length"]) == (site / file).stat().st_size
    with ThreadPoolExecutor(max_workers=6) as pool:
        files = [f for f in site.rglob("*") if f.is_file()]
        list(pool.map(compare, files))
        print(f"Offline editor: {len(files)} embedded files match", flush=True)


def build(site, target):
    with tempfile.TemporaryDirectory(dir=site.parent) as fixtures:
        shared_assets(Path(fixtures))
    with tempfile.TemporaryDirectory(dir=site.parent) as out:
        subprocess.run([sys.executable, "-B", BUILDER, site, "--target", target, "--zip", "-o", out], check=True)
        binary, = (p for p in Path(out).iterdir() if p.suffix != ".zip")
        package, = Path(out).glob("TenonEditor-*.zip")
        with zipfile.ZipFile(package) as archive:
            assert archive.testzip() is None
            assert archive.read(binary.name) == binary.read_bytes()
            assert (archive.getinfo(binary.name).external_attr >> 16) & 0o111 == 0o111
            assert archive.read("notices.txt") == (site / "notices.txt").read_bytes()
            assert b"CC0" in archive.read("licenses/Meridian.txt")
            for project in site.glob("template-*.zip"):
                with zipfile.ZipFile(project) as source:
                    if "assets/CREDITS.txt" in source.namelist():
                        assert archive.read(f"licenses/{project.stem}.txt") == source.read("assets/CREDITS.txt")
            assert {"README.md", "ide.md", "video.md", "LICENSE", "licenses/BID.txt"} <= set(archive.namelist())
        language([binary], site)
        with running([binary]) as url:
            verify(site, url)


if __name__ == "__main__":
    site = Path(sys.argv[1])
    if len(sys.argv) > 2:
        language(sys.argv[2:], site)
        with running(sys.argv[2:]) as address:
            verify(site, address)
    else:
        build(site, "linux")
