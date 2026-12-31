"""Stream package and media hashes on all supported SDK Python versions."""
from hashlib import sha256


def sha256_file(path):
    result = sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1 << 20), b""):
            result.update(block)
    return result
