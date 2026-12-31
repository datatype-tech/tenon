"""Verify priority, overlap, bounded I/O, staged handoff and a lost auxiliary asset."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def main():
    with tempfile.TemporaryDirectory(prefix="tenon-sources-") as tmp:
        root = Path(tmp)
        parts = []
        for i, asset in enumerate("abcbde"):
            name = "Zone" + str(i)
            file = asset + ".bin"
            (root / file).write_bytes(bytes([ord(asset)]) * 32768)
            (root / (name + ".tnm")).write_text(
                f"level {name} {{ entity Box{i} {{ type=box; }} entity Ball{i} {{ type=sphere; }} }}")
            parts.append(dict(name=name, level=name+".tnm", x=i*10, radius=6, files=[file]))
        (root / "Broken.tnm").write_text("level Broken { entity Missing {")
        parts.append(dict(name="Broken", level="Broken.tnm", x=60, radius=6, files=[]))
        for index, (kib, prepare) in enumerate([(64, 0), (128, 1)]):
            manifest = dict(version=1, budget_kib=kib, blocks=1, lookahead=2, prepare=prepare, regions=parts)
            (root / f"{index}.tnw").write_text(json.dumps(manifest))
        if node := shutil.which("node"):
            subprocess.run([node, ROOT / "tests/portable/source_plan.mjs", sys.argv[1], ROOT,
                            sys.argv[2], root], check=True, timeout=125)
        subprocess.run([sys.argv[1], "run", "-O2", "--root", ROOT, "--link", sys.argv[2],
                        ROOT / "tests/bid/region_sources.bid", "--", root], check=True, timeout=120)


if __name__ == "__main__":
    main()
