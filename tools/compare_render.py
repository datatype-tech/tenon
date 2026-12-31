"""Interleave two local Tenon builds and require byte-identical beauty and auxiliary films."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import statistics
import subprocess
import tempfile


def run(app, backend, options, output):
    result = subprocess.run([app, "--backend", backend, *map(str, options), "-o", output],
                            capture_output=True, text=True, timeout=300)
    if result.returncode:
        raise RuntimeError(result.stdout + result.stderr)
    return result.stdout + result.stderr


def verify(app, root, scene, threads, backend):
    run(app, backend, ["--scene", scene, "--quality", "live", "--threads", threads, "--width", 192,
              "--height", 108, "--frames", 3, "--orbit", 7, "--aov-dir", root / "aovs"],
        root / "beauty.pfm")
    files = sorted(root.rglob("*.pfm"))
    if len(files) != 8:
        raise ValueError(f"expected beauty and seven AOVs, got {files}")
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files}


def compare(args, root, threads):
    apps = [args.before.resolve(), args.after.resolve()]
    names = ["before", "after"]
    settings = ["--profile", "--scene", args.scene, "--quality", "live", "--frames", args.frames,
                "--width", args.width, "--height", args.height, "--threads", threads]
    reference = None
    for app, name in zip(apps, names):
        folder = root / name
        folder.mkdir()
        digest = verify(app, folder, args.scene, threads, args.backend)
        if reference and reference != digest:
            raise ValueError("AOV mismatch: " + ", ".join(k for k in reference if digest.get(k) != reference[k]))
        reference = digest
    samples = [[], []]
    image = None
    for i in range(args.rounds + 1):
        for j in ([1, 0] if i % 2 else [0, 1]):
            output = root / (names[j] + ".png")
            report = run(apps[j], args.backend, settings, output)
            if image and output.read_bytes() != image:
                raise ValueError("display PNG mismatch")
            image = output.read_bytes()
            match = re.search(r"mean ([\d.]+) ms .* trace ([\d.]+)", report)
            if not match:
                raise ValueError(f"unexpected profile output {report}")
            if i:
                samples[j].append({"frame": float(match[1]), "trace": float(match[2])})
    medians = [statistics.median(row["frame"] for row in data) for data in samples]
    return {"backend": args.backend, "threads": threads, "settings": list(map(str, settings)), "films": reference,
            "png": hashlib.sha256(image).hexdigest(), "samples_ms": dict(zip(names, samples)),
            "median_ms": dict(zip(names, medians)), "frame_time_reduction": 1 - medians[1] / medians[0]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("--backend", choices=["cpu", "compute", "vulkan"], default="cpu")
    parser.add_argument("--scene", default="studio")
    parser.add_argument("--threads", type=int, nargs="+", default=[1, 4])
    parser.add_argument("--width", type=int, default=320)
    parser.add_argument("--height", type=int, default=180)
    parser.add_argument("--frames", type=int, default=8)
    parser.add_argument("--rounds", type=int, default=7)
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error("rounds must be positive")
    report = []
    for threads in args.threads:
        with tempfile.TemporaryDirectory(prefix="tenon-compare-") as directory:
            report.append(compare(args, Path(directory), threads))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
