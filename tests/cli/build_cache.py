"""Cross-project reuse, coherent publication, read-only consumers and bounded cache maintenance."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from common import EXE, ROOT

sys.path.insert(0, str(ROOT / "portable"))
from cache import cached
from cache_store import entry, shared_root


def tool(*args, code=0):
    result = subprocess.run([EXE, "cache", *args, "--json"], capture_output=True, text=True, timeout=10)
    assert result.returncode == code, (args, code, result)
    return json.loads(result.stdout) if code != 2 else None


def build(name, payload, target="web", expected=None):
    project = home / name
    local = project / "build/.tenon-objects" / target
    local.mkdir(exist_ok=True, parents=True)
    output = project / "game.o"
    key = hashlib.sha256(payload).digest()
    state = cached(local, "bid-dev", project, output, lambda: key, lambda: output.write_bytes(payload))
    if expected:
        assert state == expected, (name, state, expected)
    assert output.read_bytes() == payload
    return local / "bid-dev.bin"


with tempfile.TemporaryDirectory(prefix="tenon-store-") as temp:
    home = Path(temp)
    os.environ.pop("TENON_NO_CACHE", None)
    os.environ.pop("TENON_CACHE_READ_ONLY", None)
    os.environ.pop("TENON_SHARED_CACHE", None)
    tool("stats", code=2)
    a = b"shared object\0" * 44000
    b = b"new source\0" * 50000
    build("off", a, expected="built")
    build("off", a, expected="local")
    os.environ["TENON_SHARED_CACHE"] = str(home / "bank")
    root = shared_root()
    local = build("first", a, expected="built")
    local.write_bytes(local.read_bytes()[:-1])
    build("first", a, expected="shared")
    build("second", a, expected="shared")
    build("second", a, "linux", "built")
    build("second", b, expected="built")
    build("second", a, expected="shared")
    assert tool("stats", "--verify")["entries"] == 3
    item, address = entry(root, "web/bid-dev", hashlib.sha256(a).digest())
    item.write_bytes(item.read_bytes()[:-3] + b"bad")
    assert tool("stats", "--verify", code=1)["invalid"] == [address.hex()]
    build("third", a, expected="built")
    build("fourth", a, expected="shared")
    assert not tool("stats", "--verify")["invalid"]
    os.environ["TENON_CACHE_READ_ONLY"] = "1"
    stamp = item.stat().st_mtime_ns
    build("reader", a, expected="shared")
    build("reader", b"private", expected="built")
    assert item.stat().st_mtime_ns == stamp
    assert tool("stats")["entries"] == 3
    tool("trim", "--budget-mib", "0", code=2)
    report = tool("trim", "--budget-mib", "0", "--dry-run")
    assert report["dryRun"] and report["selected"] == 3
    os.environ.pop("TENON_CACHE_READ_ONLY")
    os.environ["TENON_NO_CACHE"] = "1"
    build("first", a, expected="built")
    os.environ.pop("TENON_NO_CACHE")
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(lambda i: build("parallel-" + str(i), b"identical" * 80000), range(16)))
    assert tool("stats", "--verify")["entries"] == 4
    os.utime(item, (1, 1))
    link = root / "ff" / ("f" * 64 + ".bin")
    link.parent.mkdir(exist_ok=True)
    link.symlink_to(local)
    other = root / "ff/readme.txt"
    other.write_text("unrelated")
    report = tool("trim", "--budget-mib", "2")
    assert report["selected"] == 1 and not item.exists(), report
    assert tool("stats", "--verify")["entries"] == 3
    tool("trim", "--budget-mib", "0")
    assert tool("stats")["entries"] == 0
    assert other.is_file() and link.is_symlink() and local.is_file()
    assert not list(root.rglob(".tenon-write-*"))
