"""Exercise development and shipping ELF links with and without a sibling libbidrt.a."""
from contextlib import contextmanager
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile

cmake, bid = sys.argv[1:3]
repo = Path(__file__).resolve().parents[2]


@contextmanager
def small_directory():
    # Keep the original RUNPATH shorter than $ORIGIN/../lib on a normal /tmp.
    # Longer TMPDIR values still exercise both native linking paths.
    for _ in range(16):
        folder = Path(tempfile.gettempdir()) / secrets.token_hex(3)
        try:
            folder.mkdir(mode=0o700)
        except FileExistsError:
            continue
        try:
            yield folder
        finally:
            shutil.rmtree(folder)
        return
    raise RuntimeError("Could not allocate a short temporary SDK directory")


def build(root, folder, driver, name):
    stage = root / name
    (stage / "bin").mkdir(parents=True)
    (stage / "lib").mkdir()
    shutil.copy2(root / "libtenon_native.so", folder)
    shutil.copy2(root / "libtenon_native.so", stage / "lib")
    env = dict(os.environ, REAL_COMPILER=bid)
    env.pop("LD_LIBRARY_PATH", None)
    subprocess.run([cmake, "-DTENON_PROJECT=" + str(root / "game"), "-DTENON_LIB=" + str(folder),
                    "-DTENON_BID=" + str(driver), "-DSTAGE=" + str(stage), "-P", root / "link.cmake"],
                   check=True, env=env)
    local = root / "game/build/game"
    moved = stage.rename(root / (name + " moved"))
    release = moved / "bin/game"
    for path in (local, release):
        subprocess.run([path], check=True, env=env, cwd=root)
    assert set(moved.iterdir()) == {moved / "bin", moved / "lib"}
    data = release.read_bytes()
    assert b"$ORIGIN/../lib\0" in data
    assert os.fsencode(root) not in data and os.fsencode(folder) not in data
    return data


with tempfile.TemporaryDirectory(prefix="tenon-link-") as tmp, small_directory() as short:
    base = Path(tmp)
    (base / "game/build").mkdir(parents=True)
    (base / "game/main.bid").write_text(
        'var main() => import("std.native").call("tenon_fixture", "i32()") - 37;\n')
    subprocess.run(["cc", "-fPIC", "-shared", "-Wl,-soname,libtenon_native.so", "-x", "c", "-",
                    "-o", base / "libtenon_native.so"], check=True,
                   input=b"int tenon_fixture(void) { return 37; }\n")
    (base / "link.cmake").write_text(
        'cmake_minimum_required(VERSION 3.28)\n'
        'include([=[' + str(repo / "cmake/LinkGame.cmake") + ']=])\n'
        'tenon_link_game("${STAGE}")\n')
    other = base / "另一个 SDK, moved"
    other.mkdir()
    bare = base / "compiler only"
    bare.write_text('#!/bin/sh\nexec "$REAL_COMPILER" "$@"\n')
    bare.chmod(0o700)
    original = build(base, short, bid, "short")
    relocated = build(base, other, bid, "long")
    tools = Path(bid).resolve().parent
    if (tools / "libbidrt.a").is_file() or (tools.name == "bin" and (tools.parent / "lib/libbidrt.a").is_file()):
        assert original == relocated, "Native shipping executable depends on the SDK directory"
    build(base, short, bare, "embedded-short")
    build(base, other, bare, "embedded-long")
