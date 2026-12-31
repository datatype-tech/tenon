"""Assemble a portable report kit, optionally including a native Windows runner."""
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

HERE = Path(__file__).resolve().parent
BASE = "Tenon-Check/"


def native_client(client, build, work, hd):
    if not build or not build.strip() or len(build) > 160 or not build.isprintable():
        raise ValueError("Specify a printable build label of 1 to 160 characters")
    source = HERE / "windows"
    if not (source / "launch.c").is_file():
        raise ValueError("Create Windows test kits from a Tenon SDK with MinGW installed")
    if client.name != "game.exe" or not client.is_file() or client.is_symlink():
        raise ValueError("--client must be a packaged Windows game.exe")
    with client.open("rb") as f:
        header = f.read(64)
        if len(header) != 64 or header[:2] != b"MZ":
            raise ValueError("Expected a Windows executable")
        f.seek(struct.unpack_from("<I", header, 60)[0])
        pe = f.read(26)
        if (len(pe) != 26 or pe[:6] != b"PE\0\0\x64\x86" or pe[24:] != b"\x0b\x02" or
                struct.unpack_from("<H", pe, 22)[0] & 0x2002 != 2):
            raise ValueError("Expected an x86-64 Windows executable")
    sys.path.insert(0, str(HERE.parent / "shipping"))
    from layout import digest, paths
    payload = list(paths(client.parent, "windows", ()))
    # Encode an entire JSON string as a byte sequence. Build labels can
    # include non-ASCII text, quotes and HTML script delimiters.
    label = json.dumps(build, ensure_ascii=True).replace("<", "\\u003c")
    data = "".join(f"\\x{b:02x}" for b in label.encode("ascii"))
    (work / "release.h").write_text(f'#define TENON_CLIENT "{digest(client)}"\n'
                                    f'#define TENON_BUILD "{data}"\n', encoding="ascii")
    exe = work / "TenonCheck.exe"
    cc = shutil.which("x86_64-w64-mingw32-gcc")
    if not cc:
        raise ValueError("Install the Windows export toolchain (x86_64-w64-mingw32-gcc)")
    cmd = [cc, "-Os", "-std=c17", "-Wall", "-Wextra", "-Werror", "-static", "-s", "-municode",
           *(["-DTENON_FULL_HD=1"] if hd else []), "-Wl,--no-insert-timestamp", "-I", work, *sorted(source.glob("*.c")), "-o", exe,
           "-lbcrypt", "-lole32", "-lwindowscodecs", "-luuid"]
    try:
        subprocess.run(cmd, check=True, timeout=180)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as err:
        raise ValueError("Unable to build the Windows test runner") from err
    return [(exe, exe.name), *((p, "windows/" + rel.as_posix()) for p, rel in payload)]


def bundle(args, html):
    with TemporaryDirectory(dir=args.output.parent, prefix=".tenon-check-") as tmp:
        work = Path(tmp)
        files = [(HERE/name, name) for name in ("qualify.py", "probes.py", "kit.py", "rules.py", "evidence.py", "ngx_checks.py",
                                                "profiles.py", "ngx_status.py", "pacing.py", "live_checks.py", "live_samples.py",
                                                "frame_archive.py", "frame_contract.py",
                                                "matrix.css", "matrix.html", "matrix.js", "ngx_matrix.js", "ngx_notes.js",
                                                "README.md")]
        if args.client:
            files.extend(native_client(args.client, args.build if args.build is not None else "local", work, args.full_hd))
        elif args.build is not None:
            raise ValueError("--build needs a Windows client in kit mode")
        out = work / "kit.zip"
        with zipfile.ZipFile(out, "x", compression=zipfile.ZIP_DEFLATED) as archive:
            for src, name in files:
                archive.write(src, BASE + name)
            archive.writestr(BASE + "Matrix.html", html)
        # Publish only the finished ZIP. Do not replace an existing report.
        os.link(out, args.output)
