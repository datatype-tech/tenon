"""Check a supported release upgrade in disposable Linux and optional Wine directories."""
import argparse
import json
from pathlib import Path, PureWindowsPath
import shutil
import subprocess

from smoke import audit, games, release, require, run, sha256_file, window, workspace

RECEIPT = ".tenon-install.json"


def conflict(command, path, folder, original):
    """Reject an edited managed file, then let the same installation proceed after restoration."""
    entry = min(json.loads(original)["files"], key=lambda f: f["bytes"])
    asset = folder / entry["path"]
    previous = asset.read_bytes()
    asset.write_bytes(b"customized version")
    for mode in ("--check-upgrade", "--upgrade"):
        proc = subprocess.run([*command, mode, path], capture_output=True, text=True, timeout=240)
        require(proc.returncode == 1 and json.loads(proc.stdout)["error"] == "modifiedBuild", proc)
        require(asset.read_bytes() == b"customized version", "Overwrote an edited file")
        require((folder / RECEIPT).read_bytes() == original, "Replaced the old receipt")
        require(not list(folder.glob("Tenon-Recovery-*")), "Started an unapproved transaction")
    asset.write_bytes(previous)


def compare(folder, original, proposed):
    """Verify both sides of the transition, including retired files and all backup bytes."""
    backup, = folder.glob("Tenon-Recovery-*")
    require((backup / RECEIPT).read_bytes() == original, "Missing original receipt")
    old = {x["path"]: x for x in json.loads(original)["files"]}
    new = {x["path"]: x for x in json.loads((folder / RECEIPT).read_bytes())["files"]}
    retired, added = old.keys() - new.keys(), new.keys() - old.keys()
    changed = {key for key in new.keys() & old.keys() if new[key] != old[key]}
    expected = {"retired": len(retired), "added": len(added), "replaced": len(changed),
                "kept": len(old) - len(retired) - len(changed),
                "bytes": sum(new[k]["bytes"] for k in added | changed),
                "recovery": sum(old[k]["bytes"] for k in retired | changed)}
    require(all(proposed[k] == v for k, v in expected.items()), (proposed, expected))
    for name in retired:
        require(not (folder / name).exists(), name)
    actual = {p.relative_to(backup).as_posix() for p in backup.rglob("*") if p.is_file()}
    require(actual == changed | retired | {RECEIPT}, "Unexpected recovery contents")
    for name in retired | changed:
        require(sha256_file(backup / name).hexdigest() == old[name]["sha256"], name)
    print("Verified upgrade", proposed, flush=True)


def exercise(previous, current, out, wine=None, minimal=False):
    """Install a previous selection, protect a personal project and verify the resulting release."""
    with workspace(out, "升级 测试") as scratch:
        folder = scratch / "Tenon"
        folder.mkdir()
        path = "Z:" + str(PureWindowsPath(folder)) if wine else str(folder)
        if not wine and not previous.stat().st_mode & 0o111:
            previous = Path(shutil.copyfile(previous, scratch / "previous.run"))
            previous.chmod(0o700)
        host = [wine] if wine else []
        command = [*host, current]
        options = ["--engine", "skip"] if wine or minimal else ["--engine", "install", "--bid", "install"]
        if minimal:
            options.append("--games=false")
        run(*host, previous, "--install", path, *options, "--lang", "zh")
        user = folder / "Projects" / "main.bid"
        user.parent.mkdir()
        user.write_bytes(b"my project")
        receipt = folder / RECEIPT
        original = receipt.read_bytes()
        conflict(command, path, folder, original)
        check = json.loads(run(*command, "--check-upgrade", path))
        require(check["phase"] == "upgradeReady" and receipt.read_bytes() == original, check)
        if wine or minimal:
            result = json.loads(run(*command, "--upgrade", path))
            require(result["phase"] == "upgraded" and result["upgrade"] == check["upgrade"], result)
        else:
            window(current, "setup_upgrade.mjs", folder, out, "--fixture")
        compare(folder, original, check["upgrade"])
        require(user.read_bytes() == b"my project", "Changed personal data")
        groups = {"editor"} if minimal else {"editor", "games"}
        if not minimal and not wine:
            groups.update(("engine", "bid"))
        audit(command, folder, path, groups)
        if minimal:
            run(*command, "--add", path, "--components", "games")
            audit(command, folder, path, {"editor", "games"})
        else:
            games(folder, out, wine)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path, help="Previous packages directory with .sha256 files")
    parser.add_argument("current", type=Path, help="New packages directory")
    parser.add_argument("screenshots", type=Path, help="New directory for captures")
    parser.add_argument("--wine", type=Path, help="Optional Wine x64 executable")
    args = parser.parse_args()
    old = {k: p for k, p, _ in release(args.previous.resolve())}
    new = {k: p for k, p, _ in release(args.current.resolve())}
    out = args.screenshots.resolve()
    out.mkdir(parents=True)
    exercise(old["Linux"], new["Linux"], out, minimal=True)
    exercise(old["Linux"], new["Linux"], out)
    if args.wine:
        exercise(old["Windows"], new["Windows"], out, args.wine.resolve())


if __name__ == "__main__":
    main()
