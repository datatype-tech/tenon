"""Compare median search costs on a 32 by 32 region grid after one warm-up batch."""
import argparse
import json
from pathlib import Path
import statistics
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bid", default="bid")
    parser.add_argument("--native", type=Path, default=ROOT/"build/lib/libtenon_native.so")
    args = parser.parse_args()
    cells = [dict(name=f"C{i}", level="Room.tnm", files=[], x=(i % 32)*8, z=(i//32)*8, radius=5.8+(i % 5)/10)
             for i in range(1024)]
    with tempfile.TemporaryDirectory(prefix="tenon-region-bench-") as tmp:
        path = Path(tmp)/"Bench.tnw"
        path.write_text(json.dumps(dict(version=1, regions=cells)))
        (path.parent/"Room.tnm").write_text("level Room { entity Floor { type=box; } }")
        out = subprocess.check_output([args.bid, "run", "-O2", "--root", ROOT, "--link", args.native.resolve(),
                                       Path(__file__).with_suffix(".bid"), "--", path], text=True)
    samples = {"indexed": [], "linear": []}
    for line in out.splitlines():
        if line.startswith("LOOKUP "):
            _, name, checksum, milliseconds = line.split()
            if checksum != "63001183067":
                raise ValueError("Unexpected selected regions")
            samples[name].append(float(milliseconds))
    if any(len(values) != 8 for values in samples.values()):
        raise ValueError("Missing timing samples")
    median = {name: statistics.median(values[1:]) for name, values in samples.items()}
    print(json.dumps(dict(regions=1024, queries=16384, warmups=1, samples_ms=samples,
                          median_ms=median, speedup=median["linear"]/median["indexed"]), indent=2))


if __name__ == "__main__":
    main()
