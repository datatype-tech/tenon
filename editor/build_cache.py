"""Inspect or trim the explicitly configured shared portable build cache."""
import argparse
import json
from pathlib import Path
import re
import stat
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "portable"))
from cache_store import shared_root, readonly, restore


def files(root):
    if not root.exists():
        return
    for shard in root.iterdir():
        if (not re.fullmatch("[0-9a-f]{2}", shard.name) or shard.is_symlink()
                or not shard.is_dir()):
            continue
        for name in shard.iterdir():
            if not re.fullmatch(shard.name + r"[0-9a-f]{62}\.bin", name.name):
                continue
            try:
                info = name.lstat()
            except FileNotFoundError:
                continue
            if stat.S_ISREG(info.st_mode):
                yield info.st_mtime_ns, name, info


def inspect(root, verify):
    entries, size, invalid = 0, 0, []
    for _, name, info in files(root):
        if verify and not restore(name, bytes.fromhex(name.stem)):
            if not name.exists():
                continue
            invalid.append(name.stem)
        entries += 1
        size += info.st_size
    return dict(path=str(root), entries=entries, bytes=size, verified=verify, invalid=invalid)


def trim(root, limit, dry):
    if readonly() and not dry:
        raise ValueError("TENON_CACHE_READ_ONLY is enabled")
    entries = sorted(files(root))
    size = sum(info.st_size for _, _, info in entries)
    freed = count = 0
    for modified, path, info in entries:
        if size - freed <= limit:
            break
        try:
            current = path.lstat()
            if (current.st_mtime_ns != modified or current.st_ino != info.st_ino or
                    current.st_dev != info.st_dev or path.parent.is_symlink()):
                continue
            if not dry:
                path.unlink()
        except FileNotFoundError:
            continue
        freed += info.st_size
        count += 1
    return dict(path=str(root), entries=len(entries), bytes=size, dryRun=dry, limit=limit,
                selected=count, selectedBytes=freed)


def main():
    parser = argparse.ArgumentParser(prog="tenon cache", description=__doc__)
    actions = parser.add_subparsers(dest="command", required=True)
    stats = actions.add_parser("stats", help="Report shared compiler records under TENON_SHARED_CACHE")
    stats.add_argument("--verify", action="store_true", help="Check the address and payload of every record")
    budget = actions.add_parser("trim", help="Discard least recently used shared records first")
    budget.add_argument("--budget-mib", type=int, required=True)
    budget.add_argument("--dry-run", action="store_true")
    for action in (stats, budget):
        action.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        root = shared_root()
        if root is None:
            parser.error("Set TENON_SHARED_CACHE to the absolute path of a trusted cache directory")
        if args.command == "trim":
            if args.budget_mib < 0:
                parser.error("--budget-mib must be nonnegative")
            result = trim(root, args.budget_mib * 1048576, args.dry_run)
        else:
            result = inspect(root, args.verify)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    else:
        print(f"{root}  {result['entries']} records  {result['bytes']:,} bytes")
        if args.command == "trim":
            verb = "Would remove" if args.dry_run else "Removed"
            print(f"{verb} {result['selected']} records  {result['selectedBytes']:,} bytes")
        elif args.verify:
            print(f"Invalid records: {len(result['invalid'])}")
            for name in result["invalid"]:
                print(name)
    return 1 if result.get("invalid") else 0


if __name__ == "__main__":
    sys.exit(main())
