"""Optional per-frame limits for automated sequence review on a full SDK."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from review_score import analyze


def arguments(commands, engine):
    cmd = commands.add_parser("score", help="Compare two Tenon frame sequences in output pixel space")
    cmd.set_defaults(engine=engine)
    cmd.add_argument("current", type=Path, help="Candidate frame ZIP")
    cmd.add_argument("--reference", type=Path, required=True, help="Reference frame ZIP")
    cmd.add_argument("--scale", type=int, choices=range(1, 7), default=None,
                     help="Infer the reference rate from local samples. Use 1 for identical slots or 2 to 6 for dense draws")
    cmd.add_argument("--region", type=int, nargs=4, metavar=("X", "Y", "W", "H"))
    cmd.add_argument("--check", choices=("all", "generated", "rendered"), default="all",
                     help="Apply limits to this group. At least one pair in the group is required")
    cmd.add_argument("--allow-skips", action="store_true", help="Allow unpaired samples in the chosen group")
    cmd.add_argument("--max-mae", type=float, help="Per-pair RGB MAE in [0,255]")
    cmd.add_argument("--max-block", type=float, help="Maximum MAE over any 8x8 block in [0,255]")
    cmd.add_argument("--min-ssim", type=float, help="Minimum per-pair luma block SSIM in [-1,1]")
    cmd.add_argument("--max-temporal", type=float, help="Maximum consecutive RGB change error in [0,510]")
    cmd.add_argument("-o", "--output", type=Path, required=True, help="New JSON report, also saved for failed limits")


def evaluate(report, args):
    def selected(item):
        return args.check == "all" or (args.check == "generated") == bool(item["slot"])

    rows = [r for r in report["rows"] if selected(r["current"])]
    missed = sum(selected(item) for item in report["skipped"])
    limits = dict(maxMae=args.max_mae, maxBlock=args.max_block, minSsim=args.min_ssim,
                  maxTemporal=args.max_temporal)
    failures = []
    if not rows:
        failures.append(dict(reason="no-pairs"))
    if missed and not args.allow_skips:
        failures.append(dict(reason="missing-reference", count=missed))
    if args.max_temporal is not None and not any(r["temporal"] is not None for r in rows):
        failures.append(dict(reason="no-transitions"))
    for r in rows:
        fields = dict(maxMae=r["mae"], maxBlock=r["worstBlock"]["mae"],
                      minSsim=r["ssim"], maxTemporal=r["temporal"])
        for name, value in fields.items():
            limit = limits[name]
            if limit is not None and value is not None and (value < limit if name == "minSsim" else value > limit):
                failures.append(dict(position=r["position"], reason=name, value=value, limit=limit))
    return dict(group=args.check, pairs=len(rows), skipped=missed, allowSkips=args.allow_skips, limits=limits,
                status="fail" if failures else "pass", failures=failures)


def run(args, parser):
    if args.output.suffix.lower() != ".json":
        parser.error("Supply -o NEW.json")
    for flag, limit, low, high in (("--max-mae", args.max_mae, 0, 255), ("--max-block", args.max_block, 0, 255),
                                    ("--min-ssim", args.min_ssim, -1, 1), ("--max-temporal", args.max_temporal, 0, 510)):
        if limit is not None and not low <= limit <= high:
            parser.error(f"Expected {flag} in [{low},{high}]")
    report = analyze(args)
    gate = report["check"] = evaluate(report, args)
    with TemporaryDirectory(dir=args.output.parent, prefix=".tenon-score-") as folder:
        result = Path(folder)/"metrics.json"
        result.write_text(json.dumps(report, indent=2, allow_nan=False)+"\n", encoding="utf-8")
        os.link(result, args.output)
    print(f"Tenon score | {gate['status']} | {gate['pairs']} pairs | {gate['skipped']} skipped | {args.output}")
    return 0 if gate["status"] == "pass" else 1
