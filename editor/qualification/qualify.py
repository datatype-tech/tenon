"""Record local player checks or combine evidence from multiple devices."""
import argparse
from base64 import b64encode
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys
import zlib

from frame_archive import arguments, export
from frame_contract import CHANNELS
from probes import desktop, full
from rules import CHECKS, LIVE, NGX, FORMAT, read, validate

HERE = Path(__file__).resolve().parent


def collect(args, evidence=None):
    if not (args.engine or args.client):
        raise ValueError("Specify a --client executable or --engine")
    tests = []
    hashes = {}
    for name, exe in (("engine", args.engine), ("client", args.client)):
        if exe:
            hashes[name] = sha256(exe.read_bytes()).hexdigest()
    if args.engine:
        requested = NGX if args.dlss_suite else args.require
        tests.extend(full(args.engine.resolve(), args.device, evidence, requested, args.frame_evidence))
    if args.client:
        path = args.client.resolve()
        wanted = LIVE if args.live_suite else [name for name in args.require if name in LIVE]
        tests.extend(desktop(path, args.wine, evidence, args.full_hd, bool(wanted)))
        if wanted:
            from live_checks import collect as collect_live
            tests.extend(collect_live(path, tests, hashes, wanted, evidence, args.frame_evidence))
    return validate({"schema": FORMAT, "build": args.build, "clientProfile": "full-hd" if args.full_hd else "quick",
                     "time": datetime.now(timezone.utc).isoformat(),
                     "system": f"{platform.system()} {platform.release()} · {platform.machine()}",
                     "sha256": hashes, "tests": tests})


def page(records):
    payload = json.dumps(records, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    html = (HERE/"matrix.html").read_text(encoding="utf-8")
    for name, token in (("matrix.css", "STYLE"), ("matrix.js", "VIEWER")):
        source = (HERE/name).read_text(encoding="utf-8")
        if token == "VIEWER":
            for module in ("ngx_matrix.js", "ngx_notes.js"):
                source = (HERE/module).read_text(encoding="utf-8") + "\n" + source
        checksum = b64encode(sha256(source.encode("utf-8")).digest()).decode("ascii")
        html = html.replace(f"/*{token}*/", source).replace(token + "_HASH", "'sha256-" + checksum + "'")
    return html.replace("/*RECORDS*/", payload)


def main(argv):
    engine = None
    if argv and Path(argv[0]).name == "tenon":
        engine = Path(argv.pop(0))
    parser = argparse.ArgumentParser(prog="tenon qualify", description=__doc__)
    commands = parser.add_subparsers(required=True, dest="command")
    run = commands.add_parser("run", help="Verify the local engine or a packaged desktop player")
    run.add_argument("--engine", type=Path, default=engine)
    run.add_argument("--client", type=Path, help="Path to game-live, a Linux live export, or game.exe")
    run.add_argument("--wine", help="Wine executable to test an emulated Windows client")
    run.add_argument("--dlss-suite", action="store_true", help="Probe each NGX mode and NVIDIA low latency separately")
    run.add_argument("--live-suite", action="store_true", help="Probe each NGX profile in an exported Live player")
    run.add_argument("--device", type=int, help="NVIDIA device index from --list-devices")
    run.add_argument("--build", default="local", help="Build or release identifier")
    run.add_argument("--evidence", action="store_true", help="Save record, captures, replay and traces under a new -o DIRECTORY")
    run.add_argument("--frame-evidence", action="store_true", help="Keep sampled rendered and generated PNGs on a second NGX pass")
    arguments(commands)
    from evidence import comparison, compare, retain
    comparison(commands, engine)
    if engine:
        import frame_reference
        import review_gate
        review_gate.arguments(commands, engine)
        frame_reference.arguments(commands, engine)
    report = commands.add_parser("report", help="Create a self-contained local hardware matrix")
    report.add_argument("records", type=Path, nargs="*")
    kit = commands.add_parser("kit", help="Portable report kit with optional native Windows checks")
    kit.add_argument("--client", type=Path, help="Bundle an exported game.exe and a native Windows runner")
    kit.add_argument("--build", help="Build or release identifier for the bundled client")
    for cmd in (run, kit):
        cmd.add_argument("--full-hd", action="store_true", help="Check native 1920x1080 rays, TAA and high effects")
    for cmd in (run, report, kit):
        cmd.add_argument("-o", "--output", type=Path, required=True)
    for cmd in (run, report):
        cmd.add_argument("--require", action="append", choices=CHECKS, default=[],
                         help="Return 77 for a missing or blocked check. Repeatable.")
    args = parser.parse_args(argv)
    if args.output.exists() or args.output.is_symlink():
        parser.error("Output already exists")
    if args.command == "reference":
        return frame_reference.reference(args, parser)
    if args.command == "score":
        return review_gate.run(args, parser)
    if args.command == "frames":
        return export(args)
    if args.command == "compare":
        return compare(args, parser)
    if getattr(args, "full_hd", False) and not args.client:
        parser.error("--full-hd requires --client")
    if args.command == "kit":
        from kit import bundle
        bundle(args, page([]))
        return 0
    if args.command == "report":
        if len(args.records) > 64:
            parser.error("At most 64 records per report")
        records = [read(path) for path in args.records]
        if args.require and len({r["build"] for r in records}) > 1:
            parser.error("Do not combine different builds for a required check")
        content = page(records)
    else:
        if (args.live_suite or any(k in LIVE for k in args.require)) and not args.client:
            parser.error("Live checks require --client")
        if args.frame_evidence:
            sources = [k for k in CHANNELS if (args.client if k in LIVE else args.engine)]
            if not args.evidence or not (args.dlss_suite or args.live_suite or set(args.require).intersection(sources)):
                parser.error("--frame-evidence requires --evidence and a matching FG profile or suite")
        if args.dlss_suite and not args.engine:
            parser.error("--dlss-suite requires an engine")
        if args.device is not None and (args.device < 0 or not args.engine):
            parser.error("--device needs an engine and a nonnegative index")
        if args.wine and (not args.client or args.client.suffix.lower() != ".exe"):
            parser.error("--wine needs a Windows client")
        if args.evidence:
            records = [retain(args, collect)]
            content = None
        else:
            records = [collect(args)]
            content = json.dumps(records[0], indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    if content is not None:
        with args.output.open("x", encoding="utf-8") as stream:
            stream.write(content)
    rows = [t for record in records for t in record["tests"]]
    for t in rows:
        print(f'{t["id"]:16} {t["status"]:8} {t["detail"].splitlines()[0] if t["detail"] else ""}')
    if any(t["status"] == "fail" for t in rows):
        return 1
    missing = set(args.require) - {t["id"] for t in rows if t["status"] == "pass"}
    if args.command == "run" and args.frame_evidence and not any("frameEvidence" in t["metrics"] for t in rows):
        missing.add("frame-evidence")
    if missing:
        print("Pending " + ", ".join(sorted(missing)), file=sys.stderr)
        return 77
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (OSError, ValueError, OverflowError, RecursionError, zlib.error) as error:
        sys.exit("Tenon qualification: " + str(error))
