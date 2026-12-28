"""Bind the managed .tenon/sdk link without changing a game's exact Bid dependency."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

SDK = Path(__file__).resolve().parent.parent
# Only versions with explicit project/portable regressions belong here.
SUPPORTED = {"0.1.0"}
ENTRY = re.compile(r"^([ \t]*require[ \t]+tenon[ \t]+)(\S+)([ \t]+(?:\./)?\.tenon/sdk[ \t]*\r?)$", re.M)


def current(sdk):
    match = re.fullmatch(r"package tenon ([0-9]+\.[0-9]+\.[0-9]+)\n?", (sdk / "bid.mod").read_text())
    if not match:
        raise ValueError("malformed SDK manifest")
    return match.group(1)


def inspect(sdk, project):
    path = project / "bid.mod"
    if path.is_symlink() or not path.is_file():
        raise ValueError("expected a local game bid.mod")
    body = path.read_bytes().decode("utf-8")
    entries = list(ENTRY.finditer(body))
    if len(entries) > 1:
        raise ValueError("multiple Tenon requirements in bid.mod")
    required = entries[0][2] if entries else None
    if required and required != current(sdk) and required not in SUPPORTED:
        raise ValueError(f"Tenon SDK {current(sdk)} cannot bind tenon {required}. Use a matching SDK.")
    return body, required


def package(sdk, project):
    _, required = inspect(sdk, project)
    if required and required != current(sdk):
        print(f"Tenon  {required} compatibility mode. Run 'tenon upgrade' to update the project.", flush=True)
        return f"package tenon {required}\n"
    return (sdk / "bid.mod").read_text()


def link_location(project):
    folder = project / ".tenon"
    if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
        raise ValueError("expected a local .tenon directory")
    link = folder / "sdk"
    if not link.is_symlink() and link.exists():
        raise ValueError("refusing to replace a non-link .tenon/sdk")
    return link


def bind(project):
    link = link_location(project)
    folder = link.parent
    folder.mkdir(exist_ok=True)
    source = SDK
    if (project / "bid.mod").is_file():
        text = package(SDK, project)
        if text != (SDK / "bid.mod").read_text():
            # Give old local packages their declared version while sharing the
            # tested modules. Only the generated .tenon directory is touched.
            key = hashlib.sha256(text.encode() + os.fsencode(SDK)).hexdigest()[:24]
            source = folder / ("compat-" + key)
            dirs = ("engine", "native", "samples")
            if not source.exists():
                with tempfile.TemporaryDirectory(dir=folder) as scratch:
                    stage = Path(scratch) / "view"
                    stage.mkdir()
                    (stage / "bid.mod").write_text(text)
                    for name in dirs:
                        (stage / name).symlink_to(SDK / name, target_is_directory=True)
                    try:
                        stage.rename(source)
                    except OSError:
                        if not source.is_dir():
                            raise
            if (source.is_symlink() or (source / "bid.mod").is_symlink()
                    or (source / "bid.mod").read_text() != text
                    or any(not (source / d).is_symlink() or (source / d).resolve() != SDK / d for d in dirs)):
                raise ValueError(f"unexpected contents in {source}")
    if link.is_symlink() and link.readlink() == source:
        return
    with tempfile.TemporaryDirectory(dir=folder) as scratch:
        temp = Path(scratch) / "sdk"
        temp.symlink_to(source, target_is_directory=True)
        temp.replace(link)


def upgrade(project, compiler, preview):
    body, old = inspect(SDK, project)
    if old is None or not (project / "main.bid").is_file():
        raise ValueError("expected a game with require tenon VERSION .tenon/sdk")
    version = current(SDK)
    if old == version:
        print(f"Tenon {version} is already selected")
        return
    link = link_location(project)
    print(f"Tenon  {old} -> {version}  {project}", flush=True)
    # Resolve other local packages against the real project, as in a portable
    # build. Do not edit the project or its generated link during validation.
    from build import mirror
    with tempfile.TemporaryDirectory(prefix="tenon-upgrade-") as temp:
        stage = Path(temp)
        mirror(project, stage, True)
        mod = stage / "bid.mod"
        mod.write_text(ENTRY.sub(lambda m: m[1] + version + m[3], mod.read_text()))
        (stage / ".tenon").mkdir()
        (stage / ".tenon/sdk").symlink_to(SDK, target_is_directory=True)
        subprocess.run([compiler, "check", stage], check=True)
    if preview:
        return
    path = project / "bid.mod"
    updated = ENTRY.sub(lambda m: m[1] + version + m[3], body).encode()
    before = body.encode()
    link.parent.mkdir(exist_ok=True)
    backup = link.parent / ("bid.mod-" + old + "-" + hashlib.sha256(before).hexdigest()[:16])
    if backup.is_symlink() or (backup.exists() and backup.read_bytes() != before):
        raise ValueError("unexpected existing manifest backup")
    if not backup.exists():
        with backup.open("xb") as stream:
            stream.write(before)
    with tempfile.TemporaryDirectory(dir=project) as temp:
        replacement = Path(temp) / "bid.mod"
        replacement.write_bytes(updated)
        replacement.chmod(path.stat().st_mode & 0o777)
        if path.is_symlink() or path.read_bytes() != before:
            raise ValueError("bid.mod changed during validation")
        replacement.replace(path)
        try:
            bind(project)
        except Exception:
            if path.read_bytes() == updated:
                replacement.write_bytes(before)
                replacement.chmod(path.stat().st_mode & 0o777)
                replacement.replace(path)
            raise
    print(f"Updated {path}. Previous manifest saved as {backup}")


def main():
    cli = argparse.ArgumentParser(prog="tenon")
    cli.add_argument("action", choices=["bind", "upgrade"])
    cli.add_argument("project", type=Path, nargs="?", default=Path.cwd())
    cli.add_argument("--dry-run", action="store_true")
    cli.add_argument("--bid", default=os.getenv("BID") or "bid")
    opts = cli.parse_args()
    if opts.action == "bind":
        bind(opts.project.resolve())
    else:
        upgrade(opts.project.resolve(), opts.bid, opts.dry_run)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as e:
        print(f"Tenon: {e}", file=sys.stderr)
        sys.exit(2)
