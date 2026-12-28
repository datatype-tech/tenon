"""Alternate two Tenon Linux live builds and check identical demo captures."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
from statistics import median
import subprocess


def measure(trace, count):
    events = json.loads(trace.read_bytes())["traceEvents"]
    stages = {}
    for e in events:
        if e["ph"] == "X":
            stages.setdefault(e["name"], []).append(e["dur"] / 1000)
    if set(stages) != {"scene", "bvh", "trace", "hud"} or any(len(s) != count for s in stages.values()):
        raise ValueError(f"unexpected frame count or stages in {trace}")
    full = [sum(parts) for parts in zip(*stages.values())]
    result = {k: median(s[1:]) for k, s in stages.items()}
    times = sorted(full[1:])
    samples = [e["args"] for e in events if e["name"] == "trace"]
    total = sum(s["triangles"] for s in samples)
    kept = sum(s.get("retainedTriangles", 0) for s in samples)
    result.update(frame=median(times), p95=times[int(0.95 * len(times))], first=full[0],
                  retained=kept / total if total else 0)
    return result


def compare(options):
    folder = options.output
    folder.mkdir(parents=True)
    runs = {"before": [], "after": []}
    reference = None
    args = ["--headless", "--demo", "--no-audio", "--ticks", str(options.ticks),
            "--stride", str(options.stride), "--renderer", "software", "--width", "320", "--height",
            "180", "--rays", "96", "--aa", "off", "--fx", "2"]
    env = dict(os.environ, TENON_SOFTWARE_THREADS=str(options.threads))
    for i in range(options.rounds):
        for name in (reversed(runs) if i % 2 else runs):
            path = folder / f"{name}-{i}"
            image, report = path.with_suffix(".png"), path.with_suffix(".json")
            result = subprocess.run([getattr(options, name).resolve(), *args, "--capture", image,
                                     "--trace", report], check=True, env=env, timeout=300,
                                    text=True, stdout=subprocess.PIPE)
            if options.expect and options.expect not in result.stdout:
                raise ValueError(f"demo did not print {options.expect!r} in {path}")
            digest = sha256(image.read_bytes()).hexdigest()
            reference = reference or digest
            if reference != digest:
                raise ValueError(f"final capture differs in {image}")
            runs[name].append(measure(report, options.ticks // options.stride))
    summary = {k: {metric: round(median(r[metric] for r in rows), 5) for metric in rows[0]}
               for k, rows in runs.items()}
    data = dict(arguments=args, threads=options.threads, median=summary, rounds=runs, sha256=reference)
    (folder / "comparison.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    parser.add_argument("-o", "--output", type=Path, required=True, help="New output directory")
    for opt, value in (("threads", 3), ("ticks", 120), ("stride", 1), ("rounds", 5)):
        parser.add_argument("--" + opt, type=int, default=value)
    parser.add_argument("--expect", help="Require this text in the game's demo output")
    params = parser.parse_args()
    if min(params.stride, params.rounds, params.threads) < 1 or params.ticks < 2 * params.stride:
        parser.error("expected positive settings and at least two full frames")
    if params.ticks % params.stride:
        parser.error("--ticks must be divisible by --stride")
    compare(params)
