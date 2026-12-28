"""Verify cache hits and corrupt local archives without installing packages or going online."""
import importlib.util
import hashlib
from pathlib import Path
import tempfile

root = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("tenon_bootstrap", root / "tools/setup_dependencies.py")
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)
pins = tool.PINS
assert len(bytes.fromhex(pins["bid"])) == 20
assert {"steam", "sdl", "jolt", "stb", "cgltf", "vulkan_headers", "meshoptimizer"} <= pins["archives"].keys()
for name, item in pins["archives"].items():
    assert name.isidentifier()
    assert item["url"].startswith("https://") and len(bytes.fromhex(item["sha256"])) == 32

with tempfile.TemporaryDirectory(prefix="tenon pins ") as folder:
    dest = Path(folder)
    for ext in ("zip", "tar.gz"):
        test = b"fixture"
        pins["archives"]["demo"] = {"url": "https://example.invalid/demo." + ext,
                                    "sha256": hashlib.sha256(test).hexdigest()}
        path = dest / ("demo." + ext)
        tool.run = lambda *args: (_ for _ in ()).throw(AssertionError("unexpected download"))
        for missing in (True, False):
            if not missing:
                path.write_bytes(b"stale")
            try:
                tool.archive(dest, "demo", True)
                raise AssertionError("accepted a missing or stale file")
            except ValueError:
                pass
        tool.run = lambda *args: args[-2].write_bytes(b"bad download")
        try:
            tool.archive(dest, "demo", False)
            raise AssertionError("replaced a cached file before verification")
        except ValueError:
            assert path.read_bytes() == b"stale"
        tool.run = lambda *args: args[-2].write_bytes(test)
        tool.archive(dest, "demo", False)
        assert path.read_bytes() == test
        tool.archive(dest, "demo", True)
        assert list(dest.iterdir()) == [path]
        path.unlink()
