"""Catch a stale SPIR-V cache or the return of any triangle draw pipeline."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import struct

runtime = Path(__file__).resolve().parents[2] / "portable"
folder = runtime / "compute"
source = "\n".join(p.read_text() for p in sorted(folder.glob("*.wgsl")))
shader = folder / "player.spv"
binary = shader.read_bytes()
assert (folder / "player.spv.sha256").read_text().split() == [
    hashlib.sha256(x).hexdigest() for x in (source.encode(), binary)]
assert source.count("@compute") == 4 and "@fragment" not in source and "@vertex" not in source
assert not any(tag in path.read_text() for path in (runtime / "web").glob("*.js")
               for tag in ("createRenderPipeline", "beginRenderPass", "webgl", "drawElements"))
words = struct.unpack("<" + "I" * (len(binary)//4), binary)
assert words[0] == 0x07230203
i = 5
entries = set()
while i < len(words):
    count, op = words[i] >> 16, words[i] & 65535
    assert count and i+count <= len(words)
    if op == 15:  # OpEntryPoint, GLCompute
        assert words[i+1] == 5
        entries.add(binary[(i+3)*4:(i+count)*4].split(b"\0")[0])
    i += count
assert entries == {b"raygen", b"estimate", b"denoise", b"resolve"}
if shutil.which("spirv-val"):
    subprocess.run(["spirv-val", "--target-env", "vulkan1.1", shader], check=True)
