"""Extract an isolated Ubuntu 24.04 ARM64 sysroot without installing foreign packages."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def prepare(out):
    if out.is_symlink() or out.exists():
        raise ValueError("choose a new output directory")
    out = out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    key = Path("/usr/share/keyrings/ubuntu-archive-keyring.gpg")
    if not key.is_file():
        raise ValueError("install ubuntu-keyring first")
    with tempfile.TemporaryDirectory(dir=out.parent, prefix=".tenon-arm64-") as scratch:
        work = Path(scratch)
        for folder in ("empty", "state/lists/partial", "cache/archives/partial", "debs", "system"):
            (work / folder).mkdir(parents=True)
        (work / "state/status").touch()
        # Use the Ubuntu archive keyring and private lists. Never register a
        # foreign architecture, run maintainer scripts or change host sources.
        empty = json.dumps(str(work / "empty"), ensure_ascii=False)
        (work / "apt.conf").write_text(f'Dir::Etc::main "-";\nDir::Etc::parts {empty};\n'
                                      'APT::Architecture "arm64"; APT::Architectures { "arm64"; };\n'
                                      'Acquire::Languages "none"; Acquire::Retries "3";\n')
        (work / "source.list").write_text("".join(
            f"deb [arch=arm64 signed-by={key}] https://ports.ubuntu.com/ubuntu-ports/ {name} main\n"
            for name in ("noble", "noble-updates", "noble-security")))
        opts = ["apt-get"]
        for setting, file in (("Dir::Etc::sourcelist", "source.list"), ("Dir::Etc::sourceparts", "empty"),
                              ("Dir::State", "state"), ("Dir::State::status", "state/status"),
                              ("Dir::Cache", "cache"), ("Dir::Log", "empty")):
            opts += ["-o", f"{setting}={work / file}"]

        def apt(*args):
            subprocess.run([*opts, *args], cwd=work / "debs", check=True,
                           env=dict(os.environ, APT_CONFIG=str(work / "apt.conf")))

        apt("update", "--error-on=any")
        apt("download", "x11proto-dev", "xtrans-dev", "libx11-dev", "libxext-dev", "libxfixes-dev",
            "libxcursor-dev", "libxss-dev", "libxrender-dev", "libxi-dev", "libxrandr-dev", "libxtst-dev",
            "libasound2-dev", "libcurl4-openssl-dev")
        apt("--download-only", "--no-install-recommends", "install", "-y", "libx11-6", "libxext6", "libxfixes3",
            "libxcursor1", "libxss1", "libxrender1", "libxi6", "libxrandr2", "libxtst6", "libasound2t64", "libcurl4t64")
        for directory in (work / "debs", work / "cache/archives"):
            for file in sorted(directory.glob("*.deb")):
                # libc and libgcc are already supplied by the cross compiler.
                if file.name.split("_")[0] not in ("libc6", "libgcc-s1", "gcc-14-base"):
                    subprocess.run(["dpkg-deb", "-x", file, work / "system"], check=True)
        for item in ("include/X11/Xlib.h", "include/aarch64-linux-gnu/curl/curl.h",
                     "lib/aarch64-linux-gnu/libX11.so", "lib/aarch64-linux-gnu/libcurl.so",
                     "lib/aarch64-linux-gnu/libasound.so"):
            if not (work / "system/usr" / item).is_file():
                raise ValueError(f"missing ARM64 dependency {item}")
        if out.exists() or out.is_symlink():
            raise ValueError("destination already exists")
        (work / "system").rename(out)
        print(f"ARM64 dependencies ready in {out}")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("output", type=Path)
    try:
        prepare(cli.parse_args().output)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Tenon ARM64: {error}")
