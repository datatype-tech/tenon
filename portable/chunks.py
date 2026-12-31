"""Content-addressed TVG payloads shared by the exported players."""
from collections import deque
from hashlib import sha256
from pathlib import Path, PurePosixPath
import re
import struct
import sys

HEADER = struct.Struct("<4s4I")
ENTRY = struct.Struct("<5f8I")
BLOCK = 65536
NONE = 0xffffffff


def requested(project):
    path = project / "tenon.stream"
    if not path.exists() and not path.is_symlink():
        return set()
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 1024 * 1024:
        raise ValueError(f"Invalid streaming asset list at {path}")
    items = set()
    for line, value in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        name = value.strip()
        if not name or name.startswith("#"):
            continue
        if name.startswith("world "):
            from regions import manifest
            items.update(manifest(project, name[6:].strip()))
            continue
        key = PurePosixPath(name)
        if (not name.startswith("assets/") or key.as_posix() != name or ".." in key.parts
                or "\\" in name or key.suffix.lower() not in (".tvg", ".tvt") or name in items):
            raise ValueError(f"{path}:{line}: invalid or duplicate TVG or TVT asset {name!r}")
        items.add(name)
    return items


def checksum(data):
    value = 2166136261
    for b in data:
        value = ((value ^ b) * 16777619) & NONE
    return value


def directory(path, src):
    header = src.read(HEADER.size)
    if len(header) != HEADER.size:
        raise ValueError(f"Truncated TVG header at {path}")
    magic, count, faces, size, check = HEADER.unpack(header)
    if (magic != b"TVG1" or not 1 <= count <= 65535 or count % 2 != 1
            or not 1 <= faces <= 524288 or size != path.stat().st_size):
        raise ValueError(f"Invalid TVG header at {path}")
    data = src.read(ENTRY.size * count)
    if len(data) != count * ENTRY.size or checksum(data) != check:
        raise ValueError(f"Invalid TVG directory at {path}")
    offset = HEADER.size + len(data)
    entries = list(ENTRY.iter_unpack(data))
    owned = set()
    for i, node in enumerate(entries):
        a, b, start, length = node[5:9]
        if start != offset or not length or start + length > size:
            raise ValueError(f"Invalid TVG page {i} in {path}")
        offset += length
        if a == b == NONE:
            continue
        if a >= i or b >= i or a == b or a in owned or b in owned:
            raise ValueError(f"Invalid TVG children at {i} in {path}")
        owned.update((a, b))
    if offset != size or len(owned) != count - 1:
        raise ValueError(f"Incomplete TVG hierarchy at {path}")
    return header, data, entries


def encode(work, src, dest):
    # Keep the directory and the coarsest drawable cut in the executable.
    # Siblings arrive together. Each address is (block << 16) | byte offset.
    path = Path(src.name)
    header, data, entries = directory(path, src)
    root = len(entries) - 1
    keys = []
    indices = bytearray(root * 4)
    block = bytearray()
    coarse = bytearray()

    def flush():
        if not block:
            return
        key = sha256(block).digest()
        (work / "pages").mkdir(exist_ok=True)
        (work / "pages" / (key.hex() + ".tpg")).write_bytes(block)
        keys.append(key)
        block.clear()

    def payload(i):
        start, length = entries[i][7:9]
        src.seek(start)
        item = src.read(length)
        if len(item) != length or checksum(item) != entries[i][-1]:
            raise ValueError(f"Damaged TVG page {i} at {path}")
        return item

    if not root:
        dest.write(header + data + payload(0))
        return
    dest.write(b"TPS1" + header[4:] + data + payload(root))
    todo = deque([root])
    while todo:
        a, b = entries[todo.popleft()][5:7]
        if a == NONE:
            continue
        if len(block) + entries[a][8] + entries[b][8] > BLOCK:
            flush()
        for child in (a, b):
            item = payload(child)
            # Some high-level proxies preserve many boundary vertices.
            # Keep these with the root instead of splitting a single page.
            if len(item) > BLOCK:
                struct.pack_into("<I", indices, child * 4, len(coarse))
                coarse.extend(item)
                todo.append(child)
                continue
            if len(block) + len(item) > BLOCK:
                flush()
            struct.pack_into("<I", indices, child * 4, len(keys) << 16 | len(block))
            block.extend(item)
            todo.append(child)
    flush()
    dest.write(indices)
    dest.write(coarse)
    dest.write(b"".join(keys))


def finish(work, out, previous):
    pages = work / "pages"
    if not pages.exists() and not (previous / "pages/index.txt").exists():
        return
    pages.mkdir(exist_ok=True)
    entries = sorted([*pages.glob("*.tpg"), *pages.glob("*.tnb")])
    (pages / "index.txt").write_text("".join(p.name + "\n" for p in entries))
    pages.rename(out / "pages")


def files(root):
    folder = root / "pages"
    if folder.is_symlink():
        raise ValueError(f"Linked page directory: {folder}")
    index = folder / "index.txt"
    if not index.exists() and not index.is_symlink():
        return
    if index.is_symlink() or not index.is_file() or index.stat().st_size > 16 * 1024 * 1024:
        raise ValueError(f"Invalid page manifest at {index}")
    for name in index.read_text(encoding="ascii").splitlines():
        if not re.fullmatch(r"[0-9a-f]{64}\.(?:tpg|tnb)", name):
            raise ValueError(f"Invalid page block name in {index}")
        p = folder / name
        if p.suffix == ".tnb" and not (root / "game.wasm").is_file():
            raise ValueError(f"Web asset in non-Web release at {p}")
        limit = 4 * 1024 * 1024 if p.suffix == ".tnb" else BLOCK
        if p.is_symlink() or not p.is_file() or not 0 < p.stat().st_size <= limit:
            raise ValueError(f"Missing or invalid page block at {p}")
        yield p


def deliver(root, dest):
    used = []
    for p in files(root):
        data = p.read_bytes()
        if sha256(data).hexdigest() != p.stem:
            raise ValueError(f"Damaged page block at {p}")
        (dest / "pages").mkdir(parents=True, exist_ok=True)
        (dest / "pages" / p.name).write_bytes(data)
        used.append(p.name)
    if used:
        (dest / "pages/index.txt").write_text("\n".join(used) + "\n")


if __name__ == "__main__":
    try:
        deliver(*map(Path, sys.argv[1:]))
    except (ValueError, OSError) as error:
        sys.exit(f"Tenon: {error}")
