"""Share repeated bytes across game executables without changing installed files or receipts."""
from hashlib import sha256
from pathlib import Path
import re

MINIMUM = 16 << 10
MAXIMUM = 128 << 10
BUFFER = 1 << 20
PREFIX = "game-blocks/"
# A two-byte marker avoids fixed-page alignment after a linker inserts bytes.
# Ignore padding runs and bound the scan on both sparse and high-entropy inputs.
ANCHOR = re.compile(rb"\x5a[\x00-\x0f]")


def segments(stream):
    """Keep boundaries independent of the file read size. Only the tail may be below MINIMUM."""
    data = b""
    pos = 0
    eof = False
    while True:
        if not eof and len(data)-pos < MAXIMUM:
            more = stream.read(BUFFER)
            eof = not more
            data = data[pos:] + more
            pos = 0
            continue
        if pos == len(data):
            return
        end = min(pos + MAXIMUM, len(data))
        marker = ANCHOR.search(data, pos + MINIMUM, end)
        if marker:
            end = marker.end()
        yield memoryview(data)[pos:end]
        pos = end


def player(group, name, source):
    """Only the standalone game programs share a store. All other entries remain plain ZIP files."""
    parts = name.split("/")
    return (group == "games" and len(parts) == 3 and parts[0] == "Games"
            and parts[2] in {"game", "game.exe"} and isinstance(source, Path)
            and source.stat().st_size >= MAXIMUM)


class Blocks:
    """Plan at most one copy per digest. Always re-read each input during final assembly."""

    def __init__(self):
        self.files = {}
        self.stored = set()
        self.shared = 0
        self.count = 0

    def inspect(self, name, source):
        whole = sha256()
        size, header, keys = 0, b"", []
        with source.open("rb") as stream:
            for block in segments(stream):
                if not size:
                    header = bytes(block[:20])
                key = sha256(block).hexdigest()
                keys.append(key)
                if key in self.stored:
                    self.shared += len(block)
                self.stored.add(key)
                whole.update(block)
                size += len(block)
        if size > 1 << 30:
            raise ValueError(f"Game executable exceeds the setup limit: {name}")
        self.files[name] = keys
        self.count += len(keys)
        return size, whole.hexdigest(), header

    def commit(self, manifest):
        """Skip sharing when extra ZIP headers and per-block compression outweigh the savings."""
        entries = len(manifest["files"]) - len(self.files) + len(self.stored)
        if (len(self.files) < 2 or self.shared < max(BUFFER, 512*self.count)
                or entries > 50000 or self.count > 100000):
            self.files.clear()
        else:
            manifest["gameBlocks"] = self.files

    def write(self, name, source, emitted, store):
        whole = sha256()
        size = 0
        with source.open("rb") as stream:
            for key, block in zip(self.files[name], segments(stream), strict=True):
                if sha256(block).hexdigest() != key:
                    raise ValueError(f"Component changed while packaging {name}")
                if key not in emitted:
                    store(PREFIX + key, block)
                    emitted.add(key)
                whole.update(block)
                size += len(block)
        return size, whole.hexdigest()
