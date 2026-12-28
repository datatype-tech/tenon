"""Wrap full and lightweight Linux releases in a relocatable Debian payload."""
import os
import re
import subprocess

from layout import digest, run, stage


def libraries(game):
    needs = {"libc6", "libgcc-s1"}
    packages = {"libstdc++.so.6": "libstdc++6", "libharfbuzz.so.0": "libharfbuzz0b",
                "libfreetype.so.6": "libfreetype6", "libz.so.1": "zlib1g", "libvulkan.so.1": "libvulkan1",
                "libcurl.so.4": "libcurl4t64 | libcurl4"}
    for path in [game / "game", game / "bin/game", game / "bin/game-live", *(game / "lib").glob("*.so*")]:
        if not path.is_file():
            continue
        result = run("readelf", "--dynamic", path, stdout=subprocess.PIPE, text=True,
                     env=dict(os.environ, LC_ALL="C"))
        for name in re.findall(r"\(NEEDED\).*?\[(.*?)\]", result.stdout):
            if name in packages:
                needs.add(packages[name])
    return ", ".join(sorted(needs))


def build(opts, work, dest):
    deb = work / "deb"
    prefix = "opt/tenon/" + opts.id
    folder = deb / prefix
    stage(opts, folder, "linux")
    entry = next(p for p in ("bin/game-live", "bin/game", "game") if (folder / p).is_file())
    with (folder / entry).open("rb") as f:
        header = f.read(20)
        arch = {b"\x3e\x00": "amd64", b"\xb7\x00": "arm64"}.get(header[18:20])
        if header[:6] != b"\x7fELF\x02\x01" or not arch:
            raise ValueError("expected an ELF Linux x86-64 or AArch64 player")
    launcher = deb / "usr/games" / opts.package
    launcher.parent.mkdir(parents=True)
    script = "#!/bin/sh\n"
    script += 'data="${XDG_DATA_HOME:-$HOME/.local/share}"\n'
    extra = "--window " if entry == "bin/game" else ""
    script += f'if [ "$#" -eq 0 ]; then set -- {extra}--save-dir "$data/tenon/{opts.id}"; fi\n'
    script += f'exec /{prefix}/{entry} "$@"\n'
    launcher.write_text(script)
    launcher.chmod(0o755)
    desktop = deb / "usr/share/applications" / (opts.package + ".desktop")
    desktop.parent.mkdir(parents=True)
    desktop.write_text("[Desktop Entry]\nType=Application\nCategories=Game;\nTerminal=false\n"
                       f"Name={opts.name}\nExec=/usr/games/{opts.package}\nIcon=applications-games\n")
    paths = sorted(p.relative_to(deb) for p in deb.rglob("*") if p.is_file())
    size = sum(((deb / p).stat().st_size + 1023) // 1024 for p in paths)
    control = deb / "DEBIAN/control"
    control.parent.mkdir()
    control.write_text(f"Package: {opts.package}\nVersion: {opts.version}\n"
                       f"Architecture: {arch}\nSection: games\nPriority: optional\n"
                       f"Maintainer: {opts.publisher} <{opts.email}>\nInstalled-Size: {size}\n"
                       f"Depends: {libraries(folder)}\nDescription: {opts.name}\n")
    for path in deb.rglob("*"):
        if path.is_dir():
            path.chmod(0o755)
        elif path in (desktop, control):
            path.chmod(0o644)
    deb.chmod(0o755)
    path = dest / f"{opts.package}_{opts.version}_{arch}.deb"
    run("dpkg-deb", "--build", "--root-owner-group", "--threads-max=2", "-Zxz", "-z3", deb, path)
    unpack = work / "debian-installed"
    run("dpkg-deb", "--extract", path, unpack)
    for rel in paths:
        if digest(deb / rel) != digest(unpack / rel):
            raise ValueError(f"DEB round trip failed for {rel}")
    if not os.access(unpack / prefix / entry, os.X_OK):
        raise ValueError("missing executable flag on installed game")
    return path
