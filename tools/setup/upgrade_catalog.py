"""Register installation receipt digests from previously published, verified setup packages."""
import argparse
from hashlib import sha256, file_digest
from itertools import product
import json
from pathlib import Path
from zipfile import ZipFile

CATALOG = Path(__file__).with_name("installer") / "previous.json"


def receipt(data, groups):
    """Encode schema 1 using the field order and escaping of the Go installation receipt."""
    manifest = {k: data[k] for k in ("schema", "platform", "version", "compiler")}
    manifest["files"] = [
        {k: row[k] for k in ("path", "bytes", "mode", "group", "sha256")}
        for row in data["files"] if row["group"] in groups
    ]
    if data.get("runtime"):
        manifest["runtime"] = {
            key: {k: info[k] for k in ("glibc", "libraries")}
            for key, info in sorted(data["runtime"].items())
        }
    raw = json.dumps(manifest, ensure_ascii=False, separators=(",", ":"))
    for char in "<>&\u2028\u2029":
        raw = raw.replace(char, f"\\u{ord(char):04x}")
    return raw.encode("utf-8")


def register(pack, entries):
    """Retain only digests. No old binaries or user-selected files enter a new installer."""
    expected = pack.with_name(pack.name + ".sha256").read_text().split()
    with pack.open("rb") as stream:
        if expected != [file_digest(stream, "sha256").hexdigest(), pack.name]:
            raise ValueError(f"Package checksum mismatch: {pack}")
    with ZipFile(pack) as archive:
        info = archive.getinfo("release.json")
        if info.file_size > 16 << 20:
            raise ValueError("Unexpected catalog size")
        raw = archive.read(info)
    data = json.loads(raw)
    if data["schema"] != 1 or data["platform"] not in ("linux", "windows"):
        raise ValueError("Unsupported installation receipt")
    groups = {row["group"] for row in data["files"]}
    if groups != {"editor", "engine", "games", "bid"}:
        raise ValueError("Unexpected components")
    tag = sha256(raw).hexdigest()[:12]
    for tools, samples in product(([], ["engine"], ["engine", "bid"]), ([], ["games"])):
        key = sha256(receipt(data, ["editor"] + tools + samples)).hexdigest()
        entries.setdefault(key, tag)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packages", type=Path, nargs="+", help="trusted setup files with adjacent .sha256 records")
    parser.add_argument("--output", type=Path, default=CATALOG)
    args = parser.parse_args()
    entries = json.loads(args.output.read_text()) if args.output.exists() else {}
    for package in args.packages:
        register(package, entries)
    args.output.write_text(json.dumps(entries, indent=2, sort_keys=True) + "\n")
    print(f"Registered {len(entries)} component selections")


if __name__ == "__main__":
    main()
