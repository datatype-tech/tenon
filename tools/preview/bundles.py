"""Deduplicate WebAssembly asset payloads in a fresh staging tree and precompress response variants."""
from gzip import compress, decompress
from pathlib import Path
import re

from digests import sha256_file

BLOB = re.compile(r"[a-f0-9]{64}\.tnb")
PAGE = re.compile(r"[a-f0-9]{64}\.tpg")


def shared(root, game, html):
    """Use only verified block names as cache keys. Streaming geometry stays relative to its game."""
    pages = game / "pages"
    if not pages.exists():
        return html
    index = pages / "index.txt"
    entries = index.read_text().splitlines()
    actual = [f.name for f in pages.iterdir() if f != index]
    if sorted(entries) != sorted(actual):
        raise ValueError(f"Asset pack and index differ at {game}")
    common = root / "bundles"
    parts, stream = [], []
    for name in entries:
        path = pages / name
        if not BLOB.fullmatch(name) and not PAGE.fullmatch(name):
            raise ValueError(f"Unexpected asset pack name at {game}")
        if path.is_symlink() or not path.is_file() or sha256_file(path).hexdigest() != path.stem:
            raise ValueError(f"Damaged asset block {path}")
        if PAGE.fullmatch(name):
            stream.append(name)
            continue
        size = path.stat().st_size
        if not 0 < size <= 4 * 1024 * 1024:
            raise ValueError(f"Invalid Web asset size at {path}")
        common.mkdir(exist_ok=True)
        dest = common / name
        if dest.exists():
            if dest.is_symlink() or sha256_file(dest).hexdigest() != path.stem:
                raise ValueError(f"Invalid shared asset {dest}")
            path.unlink()
        else:
            path.rename(dest)
        parts.append((size, name))
    if not parts:
        return html
    if stream:
        index.write_text("".join(name + "\n" for name in stream))
    else:
        index.unlink()
        pages.rmdir()
    prefix = "./bundles/" if game == root else "../bundles/"
    markup = [f'<meta name="tenon-bundles" content="{prefix}">']
    # Leave room for the player modules on HTTP/1.1. Fetch large blocks during Wasm compilation.
    for _, name in sorted(parts, reverse=True)[:3]:
        markup.append(f'<link rel="preload" as="fetch" href="{prefix}{name}" crossorigin fetchpriority="low">')
    if html.count("</head>") != 1:
        raise ValueError(f"Missing unique head at {game}")
    return html.replace("</head>", "\n".join(markup) + "\n</head>")


def encode(root):
    """Serve the original on identity requests and gzip only when compression pays off."""
    before = after = count = 0
    for path in sorted(Path(root).rglob("*")):
        runtime = path.parent.name == "runtime" and path.suffix in (".js", ".css")
        if not path.is_file():
            continue
        editor = (path.relative_to(root).parts[0] == "editor" and
                  path.suffix in (".js", ".css", ".json") and path.stat().st_size >= 4096)
        if not runtime and not editor and path.suffix not in (".wasm", ".tnb"):
            continue
        raw = path.read_bytes()
        packed = compress(raw, compresslevel=9, mtime=0)
        before += len(raw)
        if len(packed) * 100 >= len(raw) * 97:
            after += len(raw)
            continue
        if decompress(packed) != raw:
            raise ValueError(f"Cannot verify gzip payload for {path}")
        with path.with_suffix(path.suffix + ".gz").open("xb") as output:
            output.write(packed)
        after += len(packed)
        count += 1
    print(f"Precompressed {count} files, {before:,} -> {after:,} bytes")
