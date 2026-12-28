"""Optional Authenticode signatures for Windows and an OpenPGP release manifest."""
import re
import shutil
import subprocess
from urllib.parse import urlsplit

from layout import run


def tools(opts):
    names = []
    if opts.target != "linux":
        names.extend(["wixl", "msiinfo", "msibuild", "msiextract"])
    if opts.target != "windows":
        names.extend(["readelf", "dpkg-deb"])
    signing = [opts.pfx, opts.pass_file]
    if any(signing) or opts.ca or opts.timestamp:
        if opts.target == "linux" or not all(signing):
            raise ValueError("signing Windows requires both --pfx and --pass-file")
        for path in signing + ([opts.ca] if opts.ca else []):
            if not path.is_file() or path.resolve().is_relative_to(opts.release.resolve()):
                raise ValueError("supply signing inputs as files outside the release")
        if opts.timestamp:
            url = urlsplit(opts.timestamp)
            if url.scheme not in ("http", "https") or not url.hostname or url.username is not None:
                raise ValueError("expected an HTTP(S) timestamp URL")
        names.append("osslsigncode")
    if opts.gpg_key:
        if not re.fullmatch("[A-Fa-f0-9]{40}|[A-Fa-f0-9]{64}", opts.gpg_key):
            raise ValueError("use a full OpenPGP key fingerprint")
        names.append("gpg")
    if opts.require_signed:
        if not opts.gpg_key or (opts.target != "linux" and not opts.pfx):
            raise ValueError("--require-signed needs --gpg-key and Authenticode for Windows")
    missing = [n for n in names if not shutil.which(n)]
    if missing:
        raise ValueError("missing " + ", ".join(missing) + " (see tools/install-ubuntu.sh --ship)")


def authenticode(opts, path):
    if not opts.pfx:
        return
    out = path.with_name("signed-" + path.name)
    stamp = ["-ts", opts.timestamp] if opts.timestamp else []
    run("osslsigncode", "sign", "-pkcs12", opts.pfx.resolve(), "-readpass", opts.pass_file.resolve(),
        "-n", opts.name, "-h", "sha256", *stamp, "-in", path, "-out", out)
    trust = ["-CAfile", opts.ca.resolve()] if opts.ca else []
    run("osslsigncode", "verify", *trust, "-in", out)
    out.replace(path)


def manifest(opts, checksums):
    if not opts.gpg_key:
        return
    signature = checksums.with_suffix(".asc")
    run("gpg", "--batch", "--armor", "--local-user", opts.gpg_key, "--output", signature,
        "--detach-sign", checksums)
    result = run("gpg", "--batch", "--status-fd=1", "--verify", signature, checksums,
                 stdout=subprocess.PIPE, text=True)
    # Accept a selected signing subkey or its designated primary fingerprint.
    records = [line.split() for line in result.stdout.splitlines() if line.startswith("[GNUPG:] VALIDSIG ")]
    if not any(opts.gpg_key.upper() in (row[2], row[-1]) for row in records):
        raise ValueError("signature did not verify against the requested key")
