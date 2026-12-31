"""A release is a sorted tree of regular package files, independent of build timestamps."""
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import re

from layout import chunks, digest, paths

MIN_BLOCK, MAX_BLOCK = 16 << 10, 128 << 10
LIMIT = 32 << 30
MAX_INDEX = 32 << 20
MARK = re.compile(rb"\x00\x00|\xfe\xff|\n[!-~]")
WEB = Path(__file__).resolve().parents[2] / "portable/web-files.txt"


def encode(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")


def fingerprint(tree):
    return sha256(encode(tree)).hexdigest()


def safe(name):
    if not isinstance(name, str) or not name or name.startswith("/") or "\\" in name or ":" in name:
        raise ValueError("invalid package name")
    path = PurePosixPath(name)
    if not path.parts or name != path.as_posix() or len(name.encode()) > 4096 or len(path.parts) > 96:
        raise ValueError(f"invalid path {name!r}")
    if any(part.startswith(".") or not part.isprintable() for part in path.parts):
        raise ValueError(f"unexpected path {name!r}")
    return path


def check_web(root):
    names = set(WEB.read_text().splitlines()) | {"game.wasm", "game.parallel.wasm"}
    if not all((root / name).is_file() for name in ("game.wasm", "index.html")):
        raise ValueError("missing web game")
    pages = list(chunks.files(root))
    if len(set(pages)) != len(pages) or any(digest(p) != p.stem for p in pages):
        raise ValueError("invalid web stream data")
    names.update(p.relative_to(root).as_posix() for p in pages)
    names.add("pages/index.txt")
    for src in root.rglob("*"):
        rel = src.relative_to(root)
        if src.is_dir() or rel.as_posix() in names or (rel.parts[0] == "licenses" and src.suffix == ".txt"):
            continue
        raise ValueError(f"not a packaged web file at {src}")


def validate(root, platform):
    if platform == "web":
        check_web(root)
    else:
        for _ in paths(root, platform, ()):
            pass


def layout(root):
    """Accept a single exported client or the three directories from --target all."""
    if (root / "linux").is_dir():
        platforms = {"windows", "linux", "web"}
        if {p.name for p in root.iterdir()} != platforms:
            raise ValueError("expected exactly the three client directories")
        for platform in sorted(platforms):
            validate(root / platform, platform)
        return "all"
    platform = "windows" if (root / "game.exe").is_file() else "web" if (root / "game.wasm").is_file() else "linux"
    validate(root, platform)
    return platform


def pieces(src):
    """Anchor on common binary pairs or a line break so edits can resynchronize the next blocks."""
    buf = b""
    while True:
        more = src.read(1 << 20)
        buf += more
        start = 0
        while len(buf) - start >= MAX_BLOCK or (not more and start < len(buf)):
            end = min(len(buf), start + MAX_BLOCK)
            cut = MARK.search(buf, start + MIN_BLOCK - 2, end)
            if cut:
                end = cut.end()
            yield buf[start:end]
            start = end
        if not more:
            break
        buf = buf[start:]


def scan(root, visit=None):
    if root.is_symlink() or not root.is_dir():
        raise ValueError(f"not a release directory {root}")
    dirs, files = [], []
    for item in sorted(root.rglob("*")):
        rel = item.relative_to(root).as_posix()
        safe(rel)
        if item.is_symlink() or not (item.is_dir() or item.is_file()):
            raise ValueError(f"expected a regular file or directory at {rel}")
        (dirs if item.is_dir() else files).append(rel)
    platform = layout(root)
    entries, total = [], 0
    for rel in sorted(files):
        file = root / rel
        size, checksum, blocks = 0, sha256(), []
        with file.open("rb") as src:
            for data in pieces(src):
                key = sha256(data).hexdigest()
                if visit is not None:
                    visit(file, size, key, data)
                checksum.update(data)
                blocks.append([key, len(data)])
                size += len(data)
                total += len(data)
                if total > LIMIT:
                    raise ValueError("release is too large")
        entries.append([rel, bool(file.stat().st_mode & 0o111), size, checksum.hexdigest(), blocks])
    tree = {"layout": platform, "dirs": sorted(dirs), "files": entries}
    if len(encode(tree)) > MAX_INDEX:
        raise ValueError("package index is too large")
    return tree
