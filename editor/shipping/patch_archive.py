"""Produce and validate deterministic Tenon patch members without extracting archive paths."""
from hashlib import sha256
import json
import re
from zipfile import ZIP_DEFLATED, ZipInfo

from patch_tree import encode, fingerprint, LIMIT, MAX_BLOCK, MAX_INDEX, safe, scan

INDEX = "tenon-update.json"
SCHEMA = "tenon.patch/1"


def require(condition, message="invalid patch manifest"):
    if not condition:
        raise ValueError(message)


def hash_id(value):
    return isinstance(value, str) and re.fullmatch("[a-f0-9]{64}", value)


def source(root):
    refs = {}

    def keep(path, offset, key, data):
        refs.setdefault(key, (path, offset, len(data)))

    return scan(root, keep), refs


def write(archive, name, data):
    item = ZipInfo(name)
    item.create_system = 3
    item.external_attr = 0o100644 << 16
    archive.writestr(item, data, compress_type=ZIP_DEFLATED, compresslevel=6)


def create(archive, base, target):
    old, refs = source(base)
    seen = set()

    def add(path, offset, key, data):
        if key not in refs and key not in seen:
            write(archive, "blocks/" + key, data)
            seen.add(key)

    tree = scan(target, add)
    require(old["layout"] == tree["layout"], "different release layouts")
    doc = {"schema": SCHEMA, "base": fingerprint(old), "target": fingerprint(tree), "tree": tree}
    body = encode(doc)
    require(len(body) <= MAX_INDEX, "patch manifest is too large")
    write(archive, INDEX, body)
    return doc


def lengths(tree):
    require(isinstance(tree, dict) and set(tree) == {"layout", "dirs", "files"})
    require(tree["layout"] in ("all", "linux", "web", "windows"))
    require(isinstance(tree["dirs"], list) and isinstance(tree["files"], list))
    dirs, names, sizes, total = {"."}, set(), {}, 0
    for folder in tree["dirs"]:
        path = safe(folder)
        require(folder not in dirs and str(path.parent) in dirs)
        dirs.add(folder)
    for row in tree["files"]:
        require(isinstance(row, list) and len(row) == 5)
        name, flag, size, digest, blocks = row
        path = safe(name)
        require(name not in names and name not in dirs and str(path.parent) in dirs)
        names.add(name)
        require(type(flag) is bool and type(size) is int and 0 <= size <= LIMIT and hash_id(digest))
        require(isinstance(blocks, list))
        subtotal = 0
        for block in blocks:
            require(isinstance(block, list) and len(block) == 2)
            key, n = block
            require(hash_id(key) and type(n) is int and 0 < n <= MAX_BLOCK)
            require(sizes.setdefault(key, n) == n)
            subtotal += n
        total += size
        require(subtotal == size and total <= LIMIT)
    return sizes


def member(archive, name, limit):
    item = archive.getinfo(name)
    require(item.file_size <= limit and item.compress_type == ZIP_DEFLATED, "invalid patch entry")
    with archive.open(item) as src:
        data = src.read(limit + 1)
    require(len(data) == item.file_size, "invalid member size")
    return data


def read(archive):
    names = archive.namelist()
    require(INDEX in names and len(names) == len(set(names)), "missing or duplicate patch entry")
    raw = member(archive, INDEX, MAX_INDEX)
    doc = json.loads(raw.decode("ascii"))
    require(isinstance(doc, dict) and set(doc) == {"schema", "base", "target", "tree"})
    require(doc["schema"] == SCHEMA and hash_id(doc["base"]) and encode(doc) == raw)
    tree = doc["tree"]
    sizes = lengths(tree)
    require(fingerprint(tree) == doc["target"], "target tree checksum mismatch")
    for name in names:
        if name == INDEX:
            continue
        key = name[7:]
        require(name.startswith("blocks/") and key in sizes, "unexpected patch entry")
        data = member(archive, name, sizes[key])
        require(len(data) == sizes[key] and sha256(data).hexdigest() == key, "damaged patch block")
    return doc


def restore(archive, doc, base, dest):
    old, refs = source(base)
    require(fingerprint(old) == doc["base"], "base release checksum mismatch")
    tree = doc["tree"]
    require(tree["layout"] == old["layout"], "different release layouts")
    for name in tree["dirs"]:
        (dest / name).mkdir()
    used = {INDEX}
    for name, flag, size, digest, blocks in tree["files"]:
        out = dest / name
        checksum = sha256()
        with out.open("xb") as writer:
            for key, count in blocks:
                if key in refs:
                    src, start, n = refs[key]
                    require(n == count)
                    with src.open("rb") as reader:
                        reader.seek(start)
                        data = reader.read(count)
                else:
                    entry = "blocks/" + key
                    require(entry in archive.NameToInfo, "missing patch block")
                    data = member(archive, entry, count)
                    used.add(entry)
                require(len(data) == count and sha256(data).hexdigest() == key, "damaged block")
                writer.write(data)
                checksum.update(data)
            require(writer.tell() == size and checksum.hexdigest() == digest, "file checksum mismatch")
        out.chmod(0o755 if flag else 0o644)
    require(used == set(archive.namelist()), "unused patch data")
    require(scan(dest) == tree, "target release checksum mismatch")
