"""Exercise texture transfers on KHR and Vulkan compute with native GPU counters."""
from pathlib import Path
import subprocess
import sys
import tempfile

_, app, bid, lib, backend = sys.argv
root = Path(__file__).resolve().parents[2]
image = root / "samples/meridian/assets/fern_02/opacity.png"
with tempfile.TemporaryDirectory(prefix="tenon-migration-") as path:
    tex = Path(path) / "Leaf.tvt"
    subprocess.run([app, "mipmap", image, "-o", tex], check=True)
    sys.exit(subprocess.call([bid, "run", "-O2", "--root", root, "--link", lib,
                              root / "tests/bid/tex_transfer.bid", "--", backend, tex, image]))
