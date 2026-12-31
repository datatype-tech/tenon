"""Make repeated dense region swaps fail promptly if geometry grows per visit."""
import json
import os
from pathlib import Path
import resource
import struct
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def create(folder):
    files = []
    for side in range(2):
        prefix = f"mesh{side}"
        data = struct.pack("<9f", side, 0, 0, side+1, 0, 0, side, 1, 0) * 4096
        doc = {"asset": {"version": "2.0"}, "nodes": [{"mesh": 0}],
               "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
               "buffers": [{"byteLength": len(data), "uri": prefix+".bin"}],
               "bufferViews": [{"buffer": 0, "byteLength": len(data)}],
               "accessors": [{"bufferView": 0, "type": "VEC3", "componentType": 5126, "count": 12288}]}
        (folder / (prefix+".bin")).write_bytes(data)
        (folder / (prefix+".gltf")).write_text(json.dumps(doc))
        files.extend([prefix+".gltf", prefix+".bin"])
    regions = []
    for i, name in enumerate(("West", "East", "Bad")):
        second = 'type=sphere; material=Missing;' if i == 2 else f'type=model; src="mesh{1-i}.gltf";'
        (folder / (name+".tnm")).write_text(
            f'level {name} {{ entity A {{ type=model; src="mesh{i%2}.gltf"; }} entity B {{ {second} }} '
            'entity CarryPaint { type=material; color=0.75,0.4,0.25; } }')
        regions.append(dict(name=name, level=name+".tnm", x=i*10, radius=5, files=files))
    for prepare in (0, 1):
        spec = dict(version=1, regions=regions, budget_kib=512, blocks=16, models_kib=2048, prepare=prepare)
        spec["carry"] = [dict(name="A", pose="world")]
        (folder / f"{prepare}.tnw").write_text(json.dumps(spec))


def limit(mib):
    # Limit just the Bid process, leaving room for dynamic library mappings.
    soft, hard = resource.getrlimit(resource.RLIMIT_DATA)
    cap = mib * 1024 * 1024
    if soft == resource.RLIM_INFINITY or cap < soft:
        resource.setrlimit(resource.RLIMIT_DATA, (cap, hard))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-region-storage-") as temp:
        path = Path(temp)
        create(path)
        lib = Path(sys.argv[2]).resolve()
        program = path / "game"
        subprocess.run([sys.argv[1], "build", "-O2", "--root", ROOT, "--link", lib,
                        ROOT / "tests/bid/region_storage.bid", "-o", program], check=True, timeout=120)
        env = dict(os.environ, LD_LIBRARY_PATH=str(lib.parent)+":"+os.environ.get("LD_LIBRARY_PATH", ""))
        for mode, budget in (("retained", 512), ("scoped", 128)):
            call = [program, path / "0.tnw", path / "1.tnw", mode]
            result = subprocess.run(call, env=env, timeout=80, preexec_fn=lambda: limit(budget))
            if mode == "scoped" and result.returncode == 77:
                print("Compiler-only BID runtime, skipping scoped region test")
                continue
            result.check_returncode()
