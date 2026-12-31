"""Write a self-extracting ZIP in place with a bounded memory buffer."""
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import stat
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

BUFFER = 1024 * 1024


@dataclass(frozen=True)
class Member:
    """Reopen one compressed editor entry without storing the expanded editor in memory."""
    bundle: Path
    name: str

    @contextmanager
    def open(self):
        with ZipFile(self.bundle) as archive, archive.open(self.name) as source:
            yield source


def transfer(item, destination=None):
    """Hash the same chunks that are written and retain only enough bytes to inspect ELF headers."""
    digest, size, header = sha256(), 0, b""
    source = BytesIO(item) if isinstance(item, bytes) else (
        item.open("rb") if isinstance(item, Path) else item.open())
    with source as stream:
        while chunk := stream.read(BUFFER):
            if len(header) < 20:
                header += chunk[:20 - len(header)]
            if destination is not None:
                destination.write(chunk)
            size += len(chunk)
            digest.update(chunk)
    return size, digest.hexdigest(), header


class Suffix:
    """Present a seekable ZIP starting immediately after the host program.

    ZIP offsets stay relative to the first ZIP header, keeping the previous
    byte layout. A header rewrite cannot seek back into the compiled host.
    """

    def __init__(self, file):
        self.file = file
        self.start = file.seek(0, 2)

    def tell(self):
        return self.file.tell() - self.start

    def seek(self, offset, whence=0):
        if whence != 0 or offset < 0:
            raise ValueError("Invalid archive offset")
        return self.file.seek(self.start + offset) - self.start

    def write(self, data):
        return self.file.write(data)

    def flush(self):
        self.file.flush()


def metadata(path, mode, size):
    info = ZipInfo(path)
    info.create_system = 3
    info.external_attr = (stat.S_IFREG | mode) << 16
    info.compress_type = ZIP_DEFLATED
    info.file_size = size
    return info


def append_payload(host, records, inputs, manifest, blocks=None):
    """Append only to the unpublished staging executable. Reject any changes between passes."""
    with host.open("r+b") as file, ZipFile(Suffix(file), "w", ZIP_DEFLATED, allowZip64=False) as archive:
        emitted = set()

        def store(key, data):
            with archive.open(metadata(key, 0o644, len(data)), "w") as stream:
                stream.write(data)

        for row, source in zip(records, inputs, strict=True):
            name = row["path"]
            if blocks and name in blocks.files:
                size, digest = blocks.write(name, source, emitted, store)
            else:
                with archive.open(metadata(name, row["mode"], row["bytes"]), "w") as out:
                    size, digest, _ = transfer(source, out)
            if size != row["bytes"] or digest != row["sha256"]:
                raise ValueError(f"Component changed while packaging {row['path']}")
        archive.writestr(ZipInfo("release.json"), manifest, ZIP_DEFLATED)
