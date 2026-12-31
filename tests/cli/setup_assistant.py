"""Exercise an embedded setup host, using small private files in place of distribution binaries."""
import contextlib
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/setup"))
import build
from build import VERSION, compile_host
from upgrade_catalog import register
import setup_device
import setup_selection
from upgrade_smoke import compare, conflict


def host(base, newer=False, titles=False):
    payload = base / "data.zip"
    files = []
    with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED) as out:
        for i, group in enumerate(("editor", "engine", "bid", "games")):
            path = "Tenon/" + group + ".data"
            raw = group.encode() * ((1 << 18) + i)
            if newer and group == "editor":
                raw += b" updated"
            if newer and group == "games":
                path = "Examples/samples.data"
            out.writestr(path, raw)
            files.append(dict(path=path, group=group, bytes=len(raw), mode=0o644,
                              sha256=hashlib.sha256(raw).hexdigest()))
        if titles:
            raw = titles.read_bytes()
            out.writestr("Tenon-Games", raw)
            files.append(dict(path="Tenon-Games", group="games", bytes=len(raw), mode=0o755,
                              sha256=hashlib.sha256(raw).hexdigest()))
            for slug, title in build.GAMES.items():
                path = "Games/" + title + "/game"
                raw = slug.encode() * 8192
                out.writestr(path, raw)
                files.append(dict(path=path, group="games", bytes=len(raw), mode=0o755, sha256=hashlib.sha256(raw).hexdigest()))
        manifest = json.dumps(dict(schema=1, version=VERSION, compiler="0.5.0",
                                   platform="linux", files=files)).encode()
        out.writestr("release.json", manifest)
    result = compile_host(base, "linux", hashlib.sha256(manifest).hexdigest())
    with result.open("ab") as dst, payload.open("rb") as source:
        shutil.copyfileobj(source, dst)
    return result


def invoke(program, *args, status=0):
    child = subprocess.run([program, *args], capture_output=True, text=True, timeout=15)
    assert child.returncode == status, (child.returncode, child.stdout, child.stderr)
    return child.stdout


@contextlib.contextmanager
def window(program, **settings):
    with subprocess.Popen([program, "--no-browser", "--lang", "zh"], env={**os.environ, **settings},
                          text=True, stdout=subprocess.PIPE) as app:
        try:
            url = app.stdout.readline().strip()
            assert url.startswith("http://127.0.0.1:")
            yield url
            assert app.wait(timeout=10) == 0
        finally:
            if app.poll() is None:
                app.terminate()


def check(program, base):
    games = base / "Games with spaces 新"
    invoke(program, "--install", games, "--engine", "skip")
    state = json.loads(invoke(program, "--verify", games))
    assert state["checked"] == 2 and state["phase"] == "verified"
    invoke(program, "--install", games, status=1)
    target = games / "Tenon/games.data"
    target.write_bytes(b"locally modified")
    state = json.loads(invoke(program, "--verify", games, status=1))
    assert state["failed"] == 1 and state["first"] == "Tenon/games.data"
    assert target.read_bytes() == b"locally modified"
    (games / "Tenon/editor.data").unlink()
    if len(sys.argv) == 3:
        node, os.environ["CHROME"] = sys.argv[1:]
        subprocess.run([node, ROOT / "tests/portable/setup_startup.mjs", program, base], check=True, timeout=55)
        with window(program, BID=str(base / "SDK Tools 工具/bid")) as url:
            subprocess.run([node, ROOT / "tests/portable/setup.mjs", url, base, "", "--detection"],
                           check=True, timeout=90)
        with window(program) as url:
            subprocess.run([node, ROOT / "tests/portable/setup_verify.mjs", url, base / "安装 测试/Tenon"],
                           check=True, timeout=60)
        with window(program) as url:
            subprocess.run([node, ROOT / "tests/portable/setup_verify.mjs", url, games, "", "--repair"],
                           check=True, timeout=60)
    else:
        assert json.loads(invoke(program, "--repair", games))["repaired"] == 2
    backup, = games.glob("Tenon-Recovery-*")
    assert (backup / "Tenon/games.data").read_bytes() == b"locally modified"
    assert json.loads(invoke(program, "--repair", games))["phase"] == "verified"
    target.unlink()
    invoke(program, "--repair", games, "--verify", games, status=1)
    assert not target.exists()
    assert json.loads(invoke(program, "--repair", games))["repaired"] == 1
    assert json.loads(invoke(program, "--verify", games))["checked"] == 2
    print("Installation, occupied directory, read-only verification and selective repair OK")


def uninstall(program, base):
    """Remove only verified files in a new isolated installation, then check retained user data."""
    root = base / "Uninstall with spaces 卸载"
    invoke(program, "--install", root, "--bid", "install")
    personal = root / "User Project" / "Original.bid"
    personal.parent.mkdir()
    personal.write_text("Installer smoke test marker\n")
    receipt = root / ".tenon-install.json"
    invoke(program, "--uninstall", root, "--verify", root, status=1)
    assert receipt.is_file()
    if len(sys.argv) == 3:
        with window(program) as url:
            subprocess.run([sys.argv[1], ROOT / "tests/portable/setup_verify.mjs", url, root,
                            os.environ.get("TENON_SETUP_SHOTS", ""), "--uninstall"], check=True, timeout=90)
    else:
        state = json.loads(invoke(program, "--uninstall", root))
        assert state["removed"] == 4 and state["phase"] == "uninstalled" and state["reclaimed"] == state["total"]
        assert "backup" not in state
    assert not receipt.exists() and list(root.iterdir()) == [personal.parent]
    assert personal.read_text() == "Installer smoke test marker\n"
    invoke(program, "--uninstall", root, status=1)


def upgrade(old, base):
    """Compile a successor with a private history, using the public receipt registration path."""
    newer = base / "newer"
    newer.mkdir()
    shutil.copytree(build.HERE / "installer", newer / "installer")
    digest = hashlib.sha256(old.read_bytes()).hexdigest()
    old.with_name(old.name + ".sha256").write_text(digest + "  " + old.name + "\n")
    entries = {}
    register(old, entries)
    assert len(entries) == 6
    (newer / "installer/previous.json").write_text(json.dumps(entries))
    with patch.object(build, "HERE", newer):
        current = host(newer, newer=True)
    folder = base / "Previous build"
    invoke(old, "--install", folder, "--engine", "skip")
    personal = folder / "Notes.txt"
    personal.write_text("Keep me")
    receipt = folder / ".tenon-install.json"
    original = receipt.read_bytes()
    conflict([current], folder, folder, original)
    check = json.loads(invoke(current, "--check-upgrade", folder))
    assert check["phase"] == "upgradeReady" and original == receipt.read_bytes()
    if len(sys.argv) == 3:
        with window(current) as url:
            subprocess.run([sys.argv[1], ROOT / "tests/portable/setup_upgrade.mjs", url, folder, "", "--fixture"],
                           check=True, timeout=75)
    else:
        result = json.loads(invoke(current, "--upgrade", folder))
        assert result["phase"] == "upgraded" and result["upgrade"] == check["upgrade"]
    compare(folder, original, check["upgrade"])
    assert json.loads(invoke(current, "--verify", folder))["checked"] == 2
    assert personal.read_text() == "Keep me"
    assert (folder / "Examples/samples.data").is_file()
    assert not (folder / "Tenon/games.data").exists()
    invoke(old, "--upgrade", folder, status=1)
    print("Trusted update, conflict, replacement, retirement, recovery and project preservation OK")


with tempfile.TemporaryDirectory(prefix="tenon-setup-") as folder:
    work = Path(folder)
    os.environ["BID"] = str(work / "missing-bid")
    binary = host(work)
    os.environ["XDG_DATA_HOME"] = str(work / "xdg")
    check(binary, work)
    upgrade(binary, work)
    uninstall(binary, work)
    if len(sys.argv) == 3:
        setup_device.exercise(work, sys.argv[1], window)
        setup_selection.exercise(work / "Selection", ROOT, sys.argv[1], compile_host, host, invoke, window)
