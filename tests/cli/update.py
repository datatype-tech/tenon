"""Move, modify, delete and restore exported client files through the public patch command."""
from hashlib import sha256
import json
from pathlib import Path
import random
import shutil
import subprocess
import sys
import tempfile
import zipfile

app = Path(sys.argv[1]).resolve()


def call(*args, error=False):
    result = subprocess.run([app, "patch", *args, "--json"], capture_output=True, text=True, timeout=45)
    assert result.returncode == (2 if error else 0), (args, result.stdout, result.stderr)
    if not error:
        return json.loads(result.stdout)


def tree(folder):
    return {p.relative_to(folder): (p.stat().st_mode & 0o111, sha256(p.read_bytes()).digest())
            if p.is_file() else None for p in folder.rglob("*")}


def mutate(func):
    with zipfile.ZipFile(patch) as src, zipfile.ZipFile("broken.tnp", "w", zipfile.ZIP_DEFLATED) as dest:
        for name in src.namelist():
            item = func(name, src.read(name))
            if item is not None:
                dest.writestr(name, item)
    call("apply", before, "broken.tnp", "-o", "Bad", error=True)
    assert not Path("Bad").exists() and not list(root.glob(".tenon-*"))


def test():
    import os
    os.chdir(root)
    for name in ["linux", "web", "windows"]:
        (before / name / "licenses").mkdir(parents=True)
        (before / name / "licenses" / "Project.txt").write_text("Harbor\n")
    large = random.Random(2399).randbytes(3 << 20)
    (before / "linux/game").write_bytes(large)
    (before / "linux/game").chmod(0o755)
    (before / "linux/assets").mkdir()
    (before / "linux/assets/岛.bin").write_bytes(large[100:])
    (before / "linux/assets/old.txt").write_text("removed")
    (before / "windows/game.exe").write_bytes(large)
    (before / "web/game.wasm").write_bytes(large)
    (before / "web/index.html").write_text("Old\n")
    shutil.copytree(before, target)
    (target / "linux/assets/old.txt").unlink()
    (target / "linux/assets/岛.bin").rename(target / "linux/assets/Rock.bin")
    (target / "linux/assets/Rock.bin").chmod(0o755)
    (target / "linux/assets/empty.dat").touch()
    (target / "linux/assets/empty-dir").mkdir()
    (target / "web/index.html").write_text("New\n")
    (target / "windows/game.exe").write_bytes(large[:9000] + b"more" + large[9000:])
    (target / "web/game.wasm").write_bytes(large[:1 << 20] + b"edit" + large[(1 << 20) + 7:])
    pages = target / "windows/pages"
    pages.mkdir()
    name = sha256(b"page").hexdigest() + ".tpg"
    (pages / name).write_bytes(b"page")
    (pages / "index.txt").write_text(name + "\n")
    snapshots = tree(before), tree(target)
    info = call("create", before, target, "-o", patch)
    assert info["layout"] == "all" and info["patch_bytes"] < 1 << 20 and info["reused_bytes"] > 10 << 20, info
    assert call("inspect", patch) == info
    assert call("create", before, target, "-o", "repeat.tnp") == info
    assert patch.read_bytes() == Path("repeat.tnp").read_bytes()
    call("verify", before, patch, "--sha256", "0" * 64, error=True)
    ok = call("verify", before, patch, "--sha256", info["sha256"])
    assert ok["verified"] and ok["target"] == info["target"]
    call("apply", before, patch, "-o", "New")
    assert tree(Path("New")) == snapshots[1]
    call("apply", before, patch, "-o", "New", error=True)
    call("apply", target, patch, "-o", "Bad", error=True)
    call("create", before, target, "-o", patch, error=True)
    call("create", before, target, "-o", before / "nested.tnp", error=True)
    mutate(lambda n, b: b if n.endswith(".json") else bytes(len(b)))
    mutate(lambda n, b: b if n.endswith(".json") else None)
    mutate(lambda n, b: b.replace(b"Rock.bin", b"../X.bin") if n.endswith(".json") else b)
    assert not Path("X.bin").exists()
    assert (tree(before), tree(target)) == snapshots
    (pages / name).write_bytes(b"broken")
    call("create", before, target, "-o", "bad.tnp", error=True)
    assert not Path("bad.tnp").exists()
    for platform in ["linux", "web", "windows"]:
        src = before / platform
        one = call("create", src, src, "-o", "same-" + platform)
        assert one["new_blocks"] == 0 and one["target"] == one["base"]
        call("verify", src, "same-" + platform)
    (target / "linux/shortcut").symlink_to(before)
    call("create", before / "linux", target / "linux", "-o", "invalid", error=True)
    print("Deterministic differential updates", info)


with tempfile.TemporaryDirectory(prefix="tenon-update-test-") as tmp:
    root = Path(tmp)
    before, target, patch = root / "One", root / "Two", root / "Game.tnp"
    test()
