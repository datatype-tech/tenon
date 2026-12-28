"""Pack an exported Tenon browser editor into a native, offline executable."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent / "desktop"
TARGETS = {
    "linux": ("x86_64-linux-gnu-gcc", "TenonEditor-linux-x64"),
    "linux-arm64": ("aarch64-linux-gnu-gcc", "TenonEditor-linux-arm64"),
    "windows": ("x86_64-w64-mingw32-gcc", "TenonEditor.exe"),
}
TYPES = {
    ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
    ".png": "image/png", ".svg": "image/svg+xml", ".txt": "text/plain", ".wasm": "application/wasm",
    ".zip": "application/zip",
}
REQUIRED = {"index.html", "Meridian.zip", "view.json", "tree.json", "sdk.json", "game/index.html",
            "game/game.wasm", "game/viewport.wasm", "vendor.js", "notices.txt", "mux.js"}


def resources(site):
    if not site.is_dir() or site.is_symlink():
        raise ValueError("Expected the directory exported by tools/editor/sample.py")
    paths = {}
    for file in sorted(site.rglob("*")):
        name = file.relative_to(site).as_posix()
        if file.is_symlink():
            raise ValueError("Links cannot be embedded")
        if file.is_dir():
            continue
        if not file.is_file() or not re.fullmatch(r"(?:game/(?:licenses/)?)?[A-Za-z0-9][A-Za-z0-9_.-]*", name):
            raise ValueError(f"Unexpected editor resource: {name}")
        if file.suffix not in TYPES or file.stat().st_size > 128 * 1024**2:
            raise ValueError(f"Unsupported resource: {name}")
        paths[name] = file
    if not REQUIRED <= paths.keys() or 'name="tenon-sample"' not in paths["index.html"].read_text():
        raise ValueError("Expected a complete static editor export")
    if sum(f.stat().st_size for f in paths.values()) > 256 * 1024**2:
        raise ValueError("Editor assets exceed 256 MiB")
    return paths


def archive(folder, paths):
    # The linker consumes the files verbatim. The HTTP host has no dependency
    # on the directory next to the executable, or on the working directory.
    entries = []
    with (folder / "site.bin").open("wb") as stream:
        for name, file in paths.items():
            data = file.read_bytes()
            entries.append(f'    {{"/{name}", "{TYPES[file.suffix]}", {stream.tell()}u, {len(data)}}},')
            stream.write(data)
    table = "\n".join(entries)
    (folder / "files.h").write_text("static const Resource files[] = {\n" + table + "\n};\n")
    (folder / "site.S").write_text(
        '#ifdef _WIN32\n.section .rdata,"dr"\n#else\n.section .rodata\n#endif\n'
        '.balign 16\n.global tenon_archive\ntenon_archive:\n.incbin "site.bin"\n'
        '#ifndef _WIN32\n.section .note.GNU-stack,"",%progbits\n#endif\n')


def build(site, destination, targets):
    paths = resources(site)
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination, prefix=".tenon-host-") as temp:
        root = Path(temp)
        archive(root, paths)
        for target in targets:
            compiler, name = TARGETS[target]
            command = [compiler, "-std=c11", "-D_POSIX_C_SOURCE=200809L", "-Wall", "-Wextra", "-Werror",
                       "-Os", "-s", "-I.", HERE / "main.c", HERE / "site.c", "site.S", "-o", name]
            if target == "windows":
                command += ["-static", "-Wl,--no-insert-timestamp", "-lws2_32", "-lshell32"]
            else:
                command += ["-fPIE", "-pie", "-Wl,-z,relro,-z,now"]
            subprocess.run(command, cwd=root, check=True)
            os.replace(root / name, destination / name)
            print(destination / name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", type=Path)
    parser.add_argument("-o", "--output", type=Path, required=True)
    parser.add_argument("--target", choices=["all", *TARGETS], default="all")
    args = parser.parse_args()
    try:
        build(args.site, args.output, TARGETS if args.target == "all" else [args.target])
    except (ValueError, OSError, subprocess.CalledProcessError) as e:
        parser.error(str(e))
