"""Discover host requirements from packaged x86-64 ELF binaries, without executing them."""
import os
import re
import subprocess


def library_info(path):
    probe = subprocess.run(["readelf", "-W", "-d", "-V", path],
                           env={**os.environ, "LC_ALL": "C"}, check=True,
                           stdout=subprocess.PIPE, text=True)
    versions = [tuple(map(int, raw.split("."))) for raw in
                re.findall(r"\bName: GLIBC_([0-9]+(?:\.[0-9]+)+)\b", probe.stdout)]
    libraries = set(re.findall(r"\(NEEDED\).*?\[([^\]]+)\]", probe.stdout))
    return max(versions, default=()), libraries


class Requirements:
    """Exclude the dynamic libraries provided by each component from the host checklist."""

    def __init__(self):
        self.versions = {}
        self.needed = {}
        self.provided = {}

    def add(self, group, name, path, data):
        if group not in ("engine", "bid") or not data.startswith(b"\x7fELF\x02\x01"):
            return
        if data[18:20] != b"\x3e\x00" or data[16:18] not in (b"\x02\x00", b"\x03\x00"):
            return
        if not name.startswith(("Engine/bin/", "Engine/lib/", "Bid/bin/", "Bid/lib/", "Bid/libexec/")):
            return
        version, libraries = library_info(path)
        self.versions[group] = max(self.versions.get(group, ()), version)
        self.needed.setdefault(group, set()).update(libraries)
        if "/lib/" in name:
            self.provided.setdefault(group, set()).add(name.split("/")[-1])

    def export(self):
        return {key: {"glibc": ".".join(map(str, version)),
                      "libraries": sorted(self.needed[key] - self.provided.get(key, set()))}
                for key, version in self.versions.items()}
