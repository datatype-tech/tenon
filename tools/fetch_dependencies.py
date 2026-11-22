#!/usr/bin/env python3
"""Download complete pinned upstream trees; do not modify an existing checkout."""

import argparse
import concurrent.futures
import hashlib
import json
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "tools/dependencies.json"


def fetch(item):
    name, spec, update_lock = item
    destination = ROOT / "third_party" / name
    marker = destination / ".tenon-source.json"
    if marker.exists():
        observed = json.loads(marker.read_text())
        if observed["revision"] != spec["revision"]:
            raise RuntimeError(f"{name}: existing source revision differs; refusing overwrite")
        if spec.get("sha256") and observed["sha256"] != spec["sha256"]:
            raise RuntimeError(f"{name}: existing source archive digest differs")
        return name, observed["sha256"]
    if destination.exists():
        raise RuntimeError(f"{destination}: existing unrecognized directory")
    cache = ROOT / "build-deps/downloads"
    cache.mkdir(parents=True, exist_ok=True)
    archive = cache / f"{name}-{spec['revision']}.tar.gz"
    if not archive.exists():
        partial = archive.with_suffix(".part")
        url = f"https://codeload.github.com/{spec['repository']}/tar.gz/{spec['revision']}"
        subprocess.run(["curl", "--fail", "--location", "--retry", "3", "--silent", "--show-error", "--output", str(partial), url], check=True)
        partial.replace(archive)
    with archive.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if spec.get("sha256") != digest:
        if not update_lock or spec.get("sha256"):
            raise RuntimeError(f"{name}: missing/mismatched SHA-256; initial locks require --lock")
    with tempfile.TemporaryDirectory(prefix=f"{name}-", dir=cache) as temporary:
        with tarfile.open(archive) as source:
            source.extractall(temporary, filter="data")
        children = list(Path(temporary).iterdir())
        if len(children) != 1 or not children[0].is_dir():
            raise RuntimeError(f"{name}: expected one source root")
        shutil.move(str(children[0]), destination)
    marker.write_text(json.dumps({**spec, "sha256": digest}, indent=2) + "\n")
    print(f"Ready: {name} ({spec['version']})", flush=True)
    return name, digest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lock", action="store_true", help="record initial checksums for new manifest entries")
    parser.add_argument("--jobs", type=int, default=3, choices=range(1, 9))
    args = parser.parse_args()
    dependencies = json.loads(MANIFEST.read_text())
    (ROOT / "third_party").mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(fetch, [(name, spec, args.lock) for name, spec in dependencies.items()]))
    if args.lock:
        for name, digest in results:
            dependencies[name]["sha256"] = digest
        MANIFEST.write_text(json.dumps(dependencies, indent=2) + "\n")


if __name__ == "__main__":
    main()
