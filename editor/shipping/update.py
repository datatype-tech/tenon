"""Create and verify differential updates for packaged Tenon games."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile
import zlib

from layout import digest, run
from patch_archive import create, hash_id, read, require, restore


def output(path, *roots):
    dest = path.resolve()
    if path.is_symlink() or dest.exists() or any(dest.is_relative_to(root.resolve()) for root in roots):
        raise ValueError("choose a new output outside the input releases")
    dest.parent.mkdir(parents=True, exist_ok=True)
    return dest


def publish(src, dest):
    run("mv", "-nT", "--", src, dest)
    require(not src.exists(), "output already exists")


def report(archive, doc, checksum, size):
    tree = doc["tree"]
    payload = {i.filename[7:]: i.file_size for i in archive.infolist() if i.filename.startswith("blocks/")}
    reused = total = 0
    for name, flag, length, signature, blocks in tree["files"]:
        total += length
        reused += sum(n for key, n in blocks if key not in payload)
    return {"layout": tree["layout"], "base": doc["base"], "target": doc["target"], "sha256": checksum,
            "files": len(tree["files"]), "bytes": total, "reused_bytes": reused,
            "patch_bytes": size, "new_blocks": len(payload), "new_bytes": sum(payload.values())}


def process(opts):
    if opts.command == "create":
        dest = output(opts.output, opts.base, opts.target)
        with tempfile.TemporaryDirectory(prefix=".tenon-patch-", dir=dest.parent) as tmp:
            patch = Path(tmp) / "update.tnp"
            with zipfile.ZipFile(patch, "x") as stream:
                create(stream, opts.base, opts.target)
            with zipfile.ZipFile(patch) as stream:
                doc = read(stream)
                info = report(stream, doc, digest(patch), patch.stat().st_size)
            publish(patch, dest)
            return info
    patch = opts.patch
    require(not patch.is_symlink() and patch.is_file(), "expected a patch file")
    checksum = digest(patch)
    if opts.sha256 is not None:
        require(hash_id(opts.sha256) and opts.sha256 == checksum, "patch SHA-256 mismatch")
    with zipfile.ZipFile(patch) as stream:
        doc = read(stream)
        info = report(stream, doc, checksum, patch.stat().st_size)
        if opts.command != "inspect":
            dest = output(opts.output, opts.base) if opts.command == "apply" else None
            parent = dest.parent if dest else None
            with tempfile.TemporaryDirectory(prefix=".tenon-update-", dir=parent) as tmp:
                folder = Path(tmp) / "release"
                folder.mkdir()
                restore(stream, doc, opts.base, folder)
                if dest:
                    publish(folder, dest)
            info["verified"] = True
        return info


def main():
    cli = argparse.ArgumentParser(prog="tenon patch", description=__doc__)
    sub = cli.add_subparsers(dest="command", required=True)
    modes = {"create": "compare two client directories", "inspect": "check the patch without the base",
             "verify": "reconstruct and validate in a temporary folder", "apply": "restore to a new directory"}
    for mode, label in modes.items():
        parser = sub.add_parser(mode, help=label, description=label)
        if mode != "inspect":
            parser.add_argument("base", type=Path, help="original package")
        if mode == "create":
            parser.add_argument("target", type=Path, help="new package")
        else:
            parser.add_argument("patch", type=Path, help="update file")
            parser.add_argument("--sha256", help="expected file digest from a trusted source")
        if mode in ("create", "apply"):
            parser.add_argument("-o", "--output", type=Path, required=True,
                                help="new patch file" if mode == "create" else "new package directory")
        parser.add_argument("--json", action="store_true")
    args = cli.parse_args()
    try:
        info = process(args)
    except (ValueError, OSError, RuntimeError, RecursionError, subprocess.SubprocessError, EOFError,
            zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error) as exc:
        cli.error(str(exc))
    if args.json:
        print(json.dumps(info, sort_keys=True))
    else:
        state = "verified" if info.get("verified") else "indexed"
        print(f"Tenon patch | {info['layout']} | {state} | {info['files']} files | {info['patch_bytes']} bytes")
        print(f"Target {info['bytes']} bytes, reused {info['reused_bytes']} bytes from base")
        print(f"Base   {info['base']}\nTarget {info['target']}\nSHA256 {info['sha256']}")


if __name__ == "__main__":
    main()
