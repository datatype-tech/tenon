"""Portable C and C++ objects, with per-file input and output checks."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
import subprocess

from cache import cached, content, signature
from cache_store import shared_root


def header_key(headers):
    key = hashlib.sha256()
    for path in headers:
        key.update(os.fsencode(path))
        key.update(b"\0")
        key.update(content(path))
    return key.digest()


def objects(cache, work, cc, cpp, sources, headers, check, variants=None):
    """Resolve optional alternate builds in the same pass as their baseline objects."""
    """A shared hit also depends on the system headers the remote compiler would observe."""
    enabled = os.getenv("TENON_NO_CACHE") != "1"
    shared = enabled and shared_root() is not None
    if enabled:
        common = header_key(headers)
        tools = [signature(cmd[0], cmd[1:]) for cmd in (cc, cpp)]
        paths = ("CPATH", "C_INCLUDE_PATH", "CPLUS_INCLUDE_PATH", "COMPILER_PATH", "SOURCE_DATE_EPOCH")
        for key in tools:
            key.update(common)
            key.update(repr([os.getenv(k) for k in paths]).encode())

    def compile_one(source, flags=()):
        index = int(source.suffix == ".cpp")
        command = [*(cpp if index else cc), *flags]
        stem = "host-" + source.stem + "-" + hashlib.sha256(os.fsencode(source)).hexdigest()[:16]
        if flags:
            stem += "-" + hashlib.sha256(repr(flags).encode()).hexdigest()[:12]
        obj = work / (stem + ".o")

        def key():
            value = tools[index].copy()
            if flags:
                value.update(repr(flags).encode())
            value.update(os.fsencode(source))
            value.update(content(source))
            if shared:
                code = subprocess.check_output([*command, "-E", "-P", source], cwd=work)
                value.update(hashlib.sha256(code).digest())
            return value.digest()

        hit = cached(cache, stem, work, obj, key,
                     lambda: check([*command, "-c", source, "-o", obj], work), quiet=True)
        return obj, hit

    with ThreadPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:
        results = list(pool.map(compile_one, sources))
    alternate = [compile_one(source, flags) for source, flags in (variants or {}).items()]
    counts = Counter(item[1] for item in results+alternate)
    print(f"Tenon  host objects  local {counts['local']}  shared {counts['shared']}  built {counts['built']}",
          flush=True)
    return [obj for obj, _ in results+alternate]
