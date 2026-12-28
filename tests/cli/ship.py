"""Validate installer payloads and signatures with isolated, disposable test identities."""
import hashlib
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile

app = Path(sys.argv[1]).resolve()


def run(*cmd, fail=False):
    p = subprocess.run(cmd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                       cwd=work, env=environment, timeout=90)
    if fail:
        assert p.returncode, (p.stdout, "unexpected success")
    else:
        assert p.returncode == 0, (p.returncode, p.stdout)
    return p.stdout


def file(path, data):
    path = work / path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def certificates():
    file("pass", secrets.token_hex(26).encode() + b"\n").chmod(0o600)
    run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
        "-subj", "/CN=Tenon disposable build test", "-addext", "extendedKeyUsage=codeSigning",
        "-keyout", "self.key", "-out", "self.crt")
    run("openssl", "pkcs12", "-export", "-inkey", "self.key", "-in", "self.crt", "-out", "test.pfx",
        "-passout", "file:pass")
    identity = "Tenon Build Test <example@localhost>"
    run("gpg", "--batch", "--pinentry-mode", "loopback", "--passphrase", "",
        "--quick-generate-key", identity, "ed25519", "sign", "1d")
    records = run("gpg", "--batch", "--with-colons", "--list-secret-keys")
    return next(line.split(":")[9] for line in records.splitlines() if line.startswith("fpr:"))


def source():
    source = file("sample.c", b'int main(void) {return 0;}\n')
    for system in ("linux", "windows"):
        file(f"Release/{system}/licenses/Project.txt", "著作权".encode())
        data = b"page contents"
        name = hashlib.sha256(data).hexdigest() + ".tpg"
        file(f"Release/{system}/pages/" + name, data)
        file(f"Release/{system}/pages/index.txt", (name + "\n").encode())
    run("cc", source, "-o", "Release/linux/game")
    run("x86_64-w64-mingw32-gcc", source, "-s", "-o", "Release/windows/game.exe")


def check():
    ship = [app, "ship", "Release", "--id", "studio.harbor", "--name", "港口 O'Brien", "--publisher", "星河", "--version", "1.2.4"]
    (work / "Release").mkdir()
    assert "version" in run(*ship, "--version", "256.1.1", "-o", "Out", fail=True)
    assert "output" in run(*ship, "-o", "Release/bin", fail=True)
    assert "gpg-key" in run(*ship, "-o", "Out", "--require-signed", fail=True)
    assert not (work / "Out").exists()
    tools = ["x86_64-w64-mingw32-gcc", "cc", "wixl", "msiinfo", "msibuild", "msiextract", "dpkg-deb",
             "osslsigncode", "openssl", "gpg", "gpgconf"]
    if any(not shutil.which(tool) for tool in tools):
        print("CLI checks passed. Install --portable --ship for signed round trips")
        return
    source()
    source_exe = work / "Release/windows/game.exe"
    original = source_exe.read_bytes()
    link = work / "Release/windows/licenses/External.txt"
    link.symlink_to(work / "sample.c")
    assert "regular" in run(*ship, "-o", "Out", fail=True)
    link.unlink()
    page = next((work / "Release/linux/pages").glob("*.tpg"))
    page_bytes = page.read_bytes()
    page.write_bytes(b"short")
    assert "damaged stream" in run(*ship, "--target", "linux", "-o", "Out", fail=True)
    page.write_bytes(page_bytes)
    fingerprint = certificates()
    signed = ["--pfx", "test.pfx", "--ca", "self.crt", "--pass-file", "pass", "--gpg-key", fingerprint,
              "--require-signed"]
    file("wrong", b"wrong\n")
    run(*ship, *signed, "--pass-file", "wrong", "-o", "Out", fail=True)
    assert not (work / "Out").exists() and not list(work.glob(".tenon-ship-*"))
    folder = work / "Signed packages"
    result = run(*ship, *signed, "-o", folder)
    assert result.count("signed and verified") == 2, result
    assert source_exe.read_bytes() == original
    msi, deb = next(folder.glob("*.msi")), next(folder.glob("*.deb"))
    assert "x64;" in run("msiinfo", "suminfo", msi)
    props = run("msiinfo", "export", msi, "Property")
    assert "ProductVersion\t1.2.4" in props
    assert "ProductName\t港口 O'Brien" in props and "Manufacturer\t星河" in props
    assert "港口 O'Brien" in run("msiinfo", "export", msi, "Shortcut")
    assert "WIX_UPGRADE_DETECTED" in run("msiinfo", "export", msi, "Upgrade")
    assert "--save-dir" in run("msiinfo", "export", msi, "Shortcut")
    unpacked = work / "Installed"
    unpacked.mkdir()
    run("msiextract", "-C", unpacked, msi)
    for path in (msi, next(unpacked.rglob("game.exe"))):
        run("osslsigncode", "verify", "-CAfile", "self.crt", "-in", path)
    assert run("dpkg-deb", "-f", deb, "Version").strip() == "1.2.4"
    run("dpkg-deb", "-x", deb, unpacked)
    run(unpacked / "opt/tenon/studio.harbor/game")
    launcher = unpacked / "usr/games/tenon-studio.harbor"
    run("sh", "-n", launcher)
    assert "--save-dir" in launcher.read_text() and "XDG_DATA_HOME" in launcher.read_text()
    assert len(list(unpacked.rglob("Project.txt"))) == 2
    assert len(list(unpacked.rglob("*.tpg"))) == 2
    assert not list(unpacked.rglob("*.pfx")) and not list(unpacked.rglob("pass"))
    sums = folder / "SHA256SUMS"
    run("gpg", "--verify", folder / "SHA256SUMS.asc", sums)
    assert {row[0]: row[1] for row in map(str.split, sums.read_text().splitlines())} == {
        hashlib.sha256(path.read_bytes()).hexdigest(): path.name for path in (msi, deb)}
    assert "output" in run(*ship, *signed, "-o", folder, fail=True)
    sums.write_text("damaged\n")
    run("gpg", "--verify", folder / "SHA256SUMS.asc", sums, fail=True)
    print("Signed and verified both Windows payloads, the DEB contents and the release manifest")


with tempfile.TemporaryDirectory(prefix="tenon-ship-test-") as temp:
    work = Path(temp).resolve()
    home = work / "keys"
    home.mkdir(mode=0o700)
    environment = dict(os.environ, GNUPGHOME=str(home))
    try:
        check()
    finally:
        if shutil.which("gpgconf"):
            run("gpgconf", "--kill", "gpg-agent")
