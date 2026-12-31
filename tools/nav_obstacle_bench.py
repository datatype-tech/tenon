"""Report cell tests and median elapsed time for 4096 obstacle moves after one warm-up."""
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
    points = [[x, z] for z in range(65) for x in range(65)]
    faces = [[i, i+1, i+66, i+65] for i, p in enumerate(points) if max(p) < 64]
    with tempfile.TemporaryDirectory(prefix="tenon-obstacle-bench-") as tmp:
        path = Path(tmp)/"Grid.tnav"
        path.write_text(json.dumps(dict(version=1, points=points, faces=faces)))
        out = subprocess.check_output([args.bid, "run", "-O2", "--root", ROOT, "--link", args.native.resolve(),
                                       Path(__file__).with_suffix(".bid"), "--", path], text=True)
    samples = [line.split() for line in out.splitlines() if line.startswith("SWEEP ")]
    if len(samples) != 8 or len({sample[1] for sample in samples}) != 1:
        raise ValueError("Inconsistent obstacle coverage")
    visits = int(samples[0][1])
    if not 4096 <= visits < 4096**2:
        raise ValueError("Unexpected number of cell tests")
    times = [float(sample[2]) for sample in samples]
    print(json.dumps(dict(cells=4096, moves=4096, warmups=1, samples_ms=times, median_ms=statistics.median(times[1:]),
                          tested_cells=visits, exhaustive_cells=4096**2, tests_per_move=visits/4096), indent=2))


if __name__ == "__main__":
    main()
