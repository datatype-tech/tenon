"""Construct the four selectable components from verified local build outputs."""
from hashlib import sha256
from dependencies import Requirements
from game_blocks import Blocks, PREFIX, player
from pathlib import Path
import json
import os
import re
import subprocess
from zipfile import ZipFile
from streaming import Member, append_payload, transfer

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "artifacts"
VERSION = (ROOT / "bid.mod").read_text().split()[2]
CATALOG = ROOT / "tools/setup/installer/games.json"
GAMES = {row["project"]: row["name"] for row in json.loads(CATALOG.read_text(encoding="utf-8"))}
EDITOR = {"windows": "Windows-x64", "linux": "Linux-x64"}
TENON = """#!/bin/sh
set -eu
top=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
if [ -x "$top/Bid/bin/bid" ]; then
    export PATH="$top/Bid/bin:$PATH" BID="$top/Bid/bin/bid"
fi
exec "$top/Engine/bin/tenon" "$@"
"""
PROJECTS = """#!/bin/sh
set -eu
top=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
exec "$top/tenon" editor --desktop "$@"
"""
BID = """#!/bin/sh
set -eu
top=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
export LD_LIBRARY_PATH="$top/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
exec "$top/libexec/bid" "$@"
"""


def compiler(root, llvm, license_path):
    """Keep Bid and its LLVM runtime private to the selected installation."""
    output = subprocess.check_output([root / "build/bid", "--version"], text=True).strip()
    if not re.fullmatch(r"bid 0\.5\.0 \(LLVM 18\.[0-9]+\.[0-9]+\)", output):
        raise ValueError("The release requires Bid 0.5.0 with LLVM 18")
    for src, name in (("build/bid", "libexec/bid"), ("build/bid-bind", "bin/bid-bind"),
                      ("build/libbidrt.so", "lib/libbidrt.so"), ("build/libbidrt.a", "lib/libbidrt.a"),
                      ("LICENSE", "LICENSE"), ("README.md", "README.md")):
        yield "bid", "Bid/" + name, root / src
    yield "bid", "Bid/bin/bid", BID.encode()
    yield "bid", "Bid/lib/libLLVM.so.18.1", llvm
    yield "bid", "Bid/LLVM-notices.txt", license_path


def files(root, prefix, group):
    """Allow the known CMake launcher and ABI links while omitting other symlinks."""
    root = root.resolve(strict=True)
    for item in sorted(root.rglob("*")):
        name = item.relative_to(root).as_posix()
        if item.is_symlink() and (not item.resolve(strict=True).is_relative_to(root) or
                                   not (name == "bin/ember-crossing" or name.startswith("runtime/"))):
            raise ValueError(f"Unexpected symbolic link in component: {name}")
        if not item.is_file():
            continue
        if "__pycache__" in item.parts or item.suffix == ".pyc":
            continue
        yield group, f"{prefix}/{name}", item


def components(args):
    win = args.platform == "windows"
    bundle = args.editor / f"TenonEditor-{EDITOR[args.platform]}.zip"
    launcher = "TenonEditor.exe" if win else "TenonEditor-linux-x64"
    with ZipFile(bundle) as desktop:
        for member in sorted(desktop.namelist()):
            yield "editor", "Editor/" + member, Member(bundle, member)
        if launcher not in desktop.namelist():
            raise ValueError("Missing editor binary")
    yield "editor", "Editor/Go-LICENSE.txt", args.go_notices
    yield "editor", "Editor/Tenon.svg", ART / "tenon-mark-dark.svg"
    if not (args.engine / "bin/tenon").is_file():
        raise ValueError("Expected a cmake --install output tree")
    yield "engine", "tenon", TENON.encode()
    if win:
        yield "engine", "Tenon.cmd", b'@echo off\r\nwsl.exe --cd "%~dp0." --exec /bin/sh ./tenon %*\r\n'
        yield "engine", "Tenon Projects.cmd", (
            b'@echo off\r\nwsl.exe --cd "%~dp0." --exec /bin/sh ./tenon editor --desktop %*\r\n')
    else:
        yield "engine", "Tenon-Projects", PROJECTS.encode()
    yield from files(args.engine, "Engine", "engine")
    yield from compiler(args.bid, args.llvm, args.llvm_notices)
    yield "games", ("Tenon-Games.exe" if win else "Tenon-Games"), args.arcade
    if getattr(args, "helpers", None):
        yield from files(args.helpers.installed, "Tools", "games")
    for game, title in GAMES.items():
        folder = args.games / game / "build" / ("windows" if win else "linux-live")
        if not (folder / ("game.exe" if win else "game")).is_file():
            raise ValueError(f"Missing {title} for {args.platform}")
        yield from files(folder, f"Games/{title}", "games")
        credits = args.games / game / "assets/CREDITS.txt"
        if credits.exists():
            yield "games", f"Games/{title}/CREDITS.txt", credits


class Payload:
    """Plan one manifest to embed in the host and verify it again while streaming the files."""

    def __init__(self, args):
        self.records = []
        self.inputs = []
        self.blocks = Blocks()
        share = not getattr(args, "flat_games", False)
        runtime = Requirements()
        seen = set()
        for group, key, obj in components(args):
            if (key.lower().startswith(PREFIX) or key.lower() in seen or ":" in key or "\\" in key or key.startswith("/") or
                    any(part in ("", ".", "..") for part in key.split("/"))):
                raise ValueError(f"Invalid or duplicate component entry {key}")
            seen.add(key.lower())
            if share and player(group, key, obj):
                size, digest, header = self.blocks.inspect(key, obj)
            else:
                size, digest, header = transfer(obj)
            runtime.add(group, key, obj, header)
            native = key in ("tenon", "Tenon-Projects", "Editor/TenonEditor-linux-x64", "Bid/bin/bid")
            executable = native or isinstance(obj, Path) and os.access(obj, os.X_OK)
            mode = 0o755 if executable else 0o644
            self.records.append(dict(path=key, group=group, bytes=size, mode=mode, sha256=digest))
            self.inputs.append(obj)
        manifest = dict(schema=1, platform=args.platform, version=VERSION, compiler="0.5.0",
                        files=self.records, runtime=runtime.export())
        self.blocks.commit(manifest)
        self.data = json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode()
        if len(self.data) > 16 << 20 or len(self.records) > 50000:
            raise ValueError("Setup manifest exceeds the installer limits")
        self.digest = sha256(self.data).hexdigest()

    def append(self, executable):
        append_payload(executable, self.records, self.inputs, self.data, self.blocks)


def build_payload(args, path):
    """Write a standalone payload for callers that do not need an executable wrapper."""
    plan = Payload(args)
    Path(path).write_bytes(b"")
    plan.append(Path(path))
    return plan.digest
