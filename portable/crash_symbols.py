"""Archive ELF symbols separately from the player. Do not infer identity from filenames."""
import filecmp
import os
from pathlib import Path
import platform
import struct
import shutil
import subprocess
import tempfile


def tool(arch, name):
    native = platform.machine().lower()
    target = {"arm64": "aarch64", "amd64": "x86_64"}.get(native, native)
    programs = [f"{arch}-linux-gnu-{name}", f"llvm-{name}", f"llvm-{name}-18"]
    if arch == target:
        programs.insert(0, name)
    for exe in programs:
        if shutil.which(exe):
            return exe
    raise ValueError(f"Install binutils for {arch} or llvm-{name}")


def run(command):
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            env=dict(os.environ, LC_ALL="C", DEBUGINFOD_URLS=""), timeout=60)
    if result.returncode:
        raise ValueError(result.stderr.decode("utf-8", "replace")[:512] or f"{command[0]} failed")
    return result.stdout.decode("utf-8", "replace")


def identify(file, require_symbols=False):
    """Inspect ELF64 sections directly. Older readelf fails on unrelated SDL FDO notes."""
    with file.open("rb") as stream:
        length = os.fstat(stream.fileno()).st_size

        def block(offset, size):
            if offset + size > length or size > 8 * 1024 * 1024:
                raise ValueError(f"Invalid ELF section in {file}")
            stream.seek(offset)
            data = stream.read(size)
            if len(data) != size:
                raise ValueError(f"Incomplete ELF section in {file}")
            return data

        header = block(0, 64)
        if header[:7] != b"\x7fELF\x02\x01\x01":
            raise ValueError(f"Expected a 64-bit Linux ELF file: {file}")
        kind, machine = struct.unpack_from("<HH", header, 16)
        if kind not in (2, 3) or machine not in (62, 183):
            raise ValueError(f"Unknown Tenon executable type: {file}")
        start, = struct.unpack_from("<Q", header, 40)
        stride, count, names = struct.unpack_from("<HHH", header, 58)
        if stride != 64 or not 0 < names < count:
            raise ValueError(f"Invalid ELF section headers in {file}")
        sections = list(struct.iter_unpack("<II16xQQ24x", block(start, stride * count)))
        labels = block(*sections[names][2:])
        keys, symbols = set(), False
        for index, section, offset, size in sections:
            if size and (section == 2 or labels.startswith(b".debug_info\0", index)):
                symbols = True
            if section != 7 or not labels.startswith(b".note.gnu.build-id\0", index):
                continue
            note = block(offset, size)
            if len(note) < 16:
                raise ValueError(f"Incomplete ELF build ID: {file}")
            owner, width, tag = struct.unpack_from("<III", note)
            if ((owner, tag, note[12:16]) != (4, 3, b"GNU\0") or not 1 <= width <= 32
                    or size not in (16 + width, 16 + ((width + 3) & ~3))):
                raise ValueError(f"Invalid ELF build ID: {file}")
            keys.add(note[16:16 + width].hex())
    if len(keys) != 1:
        raise ValueError(f"Missing or ambiguous ELF build ID: {file}")
    if require_symbols and not symbols:
        raise ValueError(f"Archive the original ELF before stripping symbols: {file}")
    return ("aarch64" if machine == 183 else "x86_64"), keys.pop()


def archive(file, root):
    """Create one ID-indexed record atomically. Never overwrite a different symbol file."""
    file = file.absolute()
    arch, key = identify(file, True)
    if root.is_symlink():
        raise ValueError("Expected a local symbol directory")
    root.mkdir(exist_ok=True, parents=True, mode=0o700)
    destination = root / (key + ".debug")
    with tempfile.TemporaryDirectory(dir=root.absolute()) as folder:
        temp = Path(folder) / "symbols"
        run([tool(arch, "objcopy"), "--only-keep-debug", file, temp])
        temp.chmod(0o600)
        if identify(temp, True) != (arch, key):
            raise ValueError("The extracted symbols do not match the executable")
        try:
            os.link(temp, destination)
        except FileExistsError:
            if (destination.is_symlink() or not destination.is_file()
                    or not filecmp.cmp(temp, destination, shallow=False)):
                raise ValueError(f"Different symbols already exist for {key}")
    return key, destination


def private_directory(project):
    value = os.getenv("TENON_SYMBOL_DIR")
    if not value:
        return None
    path = Path(value)
    if not path.is_absolute() or path.resolve().is_relative_to(project.resolve()):
        raise ValueError("Use an absolute TENON_SYMBOL_DIR outside the game project")
    return path


def separate(file, root):
    key, _ = archive(file, root)
    arch, _ = identify(file)
    run([tool(arch, "objcopy"), "--strip-all", file])
    if identify(file) != (arch, key):
        raise ValueError("Stripping the player changed its ELF build ID")
    print(f"Tenon  private symbols  {arch}  {key}")
