"""Verify physical setup data and every installed file hash without executing the package."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
from zipfile import BadZipFile, ZipFile

from game_blocks import MAXIMUM, PREFIX

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"preview"))
from digests import sha256_file  # noqa: E402


def inspect_payload(archive):
    """Stream complete logical files in manifest order, including each repeated reference."""
    names = set(archive.namelist())
    if len(names) != len(archive.filelist) or len(names) > 50001:
        raise ValueError("Duplicate or excessive setup entries")
    if archive.getinfo("release.json").file_size > 16 << 20:
        raise ValueError("Oversized setup manifest")
    doc = json.loads(archive.read("release.json"))
    files, table = doc["files"], doc.get("gameBlocks", {})
    if doc["schema"] != 1 or not isinstance(table, dict) or len(files) > 50000:
        raise ValueError("Unexpected setup manifest")
    used = {"release.json"}
    paths, references, total = set(), 0, 0
    for entry in files:
        path = entry["path"]
        parts = path.split("/")
        key = path.lower()
        if (key in paths or key in {"release.json", ".tenon-install.json"} or key.startswith(PREFIX)
                or any(p in ("", ".", "..") for p in parts) or any(c in path for c in "\\:\x00")):
            raise ValueError(f"Unexpected or duplicate logical path: {path}")
        paths.add(key)
        chunks = table.get(path)
        if path in table:
            if (entry["group"] != "games" or len(parts) != 3 or parts[0] != "Games"
                    or parts[-1] not in {"game", "game.exe"} or not isinstance(chunks, list) or not chunks):
                raise ValueError(f"Invalid game block table: {path}")
            references += len(chunks)
            if references > 100000:
                raise ValueError("Too many game block references")
        digest = sha256()
        size = 0
        for block in chunks or [None]:
            if chunks and (not isinstance(block, str) or len(block) != 64):
                raise ValueError(f"Invalid game block key: {path}")
            stored = PREFIX + block if chunks else path
            info = archive.getinfo(stored)
            used.add(stored)
            if chunks and not 0 < info.file_size <= MAXIMUM:
                raise ValueError(f"Invalid game block length: {path}")
            if size + info.file_size > entry["bytes"] or entry["bytes"] > 1 << 30:
                raise ValueError(f"Unexpected file length: {path}")
            part = sha256() if chunks else None
            with archive.open(info) as stream:
                for data in iter(lambda: stream.read(1 << 20), b""):
                    digest.update(data)
                    size += len(data)
                    if part:
                        part.update(data)
            if part and part.hexdigest() != block:
                raise ValueError(f"Game block checksum mismatch: {path}")
        if digest.hexdigest() != entry["sha256"] or size != entry["bytes"]:
            raise ValueError(f"Installed file checksum mismatch: {path}")
        total += size
    if used != names or set(table).difference(row["path"] for row in files):
        raise ValueError("Unreferenced setup entries or file mappings")
    return doc, {"files": len(files), "bytes": total, "sharedPrograms": len(table),
                 "blocks": len(used) - (len(files) - len(table) + 1), "references": references}


def verify(path):
    """Require the package checksum produced next to the release by the builder."""
    expected = path.with_name(path.name + ".sha256").read_text().strip().split(maxsplit=1)
    if expected != [sha256_file(path).hexdigest(), path.name]:
        raise ValueError(f"Package checksum mismatch: {path}")
    with ZipFile(path) as archive:
        return inspect_payload(archive)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packages", type=Path, nargs="+")
    args = parser.parse_args()
    try:
        for package in args.packages:
            manifest, report = verify(package)
            print(package.name, manifest["version"], manifest["platform"], json.dumps(report))
    except (ValueError, OSError, BadZipFile, KeyError, TypeError) as err:
        parser.error(str(err))
