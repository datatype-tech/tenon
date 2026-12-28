"""Build and validate MSI or DEB installers from tenon package output."""
import argparse
from pathlib import Path
import subprocess
import tempfile

import linux
import windows
import signing
from layout import digest, metadata, run


def publish(opts):
    dest = metadata(opts)
    signing.tools(opts)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".tenon-ship-", dir=dest.parent) as tmp:
        work = Path(tmp)
        output = work / "release"
        output.mkdir()
        built = []
        if opts.target != "linux":
            built.append(windows.build(opts, work, output))
        if opts.target != "windows":
            built.append(linux.build(opts, work, output))
        checksums = output / "SHA256SUMS"
        checksums.write_text("".join(f"{digest(p)}  {p.name}\n" for p in sorted(built)))
        signing.manifest(opts, checksums)
        run("mv", "-nT", "--", output, dest)
        if output.exists():
            raise ValueError("output directory already exists")
    print(f"Tenon | installers in {dest}")
    if opts.target != "linux":
        print("Windows Authenticode", "signed and verified" if opts.pfx else "unsigned")
    print("SHA256SUMS", "signed and verified" if opts.gpg_key else "unsigned")


def main():
    cli = argparse.ArgumentParser(prog="tenon ship", description=__doc__)
    cli.add_argument("release", type=Path, help="package --target all directory or selected platform")
    cli.add_argument("--target", default="all", choices=["windows", "linux", "all"])
    cli.add_argument("--id", required=True, help="persistent application identifier, e.g. studio.yard")
    cli.add_argument("--name", help="display name, defaults to --id")
    cli.add_argument("--publisher", help="publisher, defaults to --id")
    cli.add_argument("--email", default="noreply@localhost", help="DEB maintainer email")
    cli.add_argument("--version", required=True, help="game version, major.minor.build")
    cli.add_argument("-o", "--output", required=True, type=Path, help="new directory for verified installers")
    win = cli.add_argument_group("Windows Authenticode")
    win.add_argument("--pfx", type=Path, help="PKCS#12 signing certificate")
    win.add_argument("--pass-file", type=Path, help="passphrase file outside release (never put it on the command line)")
    win.add_argument("--ca", type=Path, help="optional CA bundle to verify the code signing chain")
    win.add_argument("--timestamp", help="optional RFC 3161 timestamp service URL")
    cli.add_argument("--gpg-key", help="OpenPGP fingerprint for detached SHA256SUMS signature")
    cli.add_argument("--require-signed", action="store_true", help="require manifest and applicable PE/MSI signatures")
    try:
        publish(cli.parse_args())
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        cli.error(str(exc))


if __name__ == "__main__":
    main()
