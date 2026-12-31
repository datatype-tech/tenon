"""Tenon offline Linux crash triage. No report or symbol leaves this machine."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

from decode import archive, read, summary, symbolize


def formatted(data):
    for group in data["groups"]:
        report = data["reports"][group[0]]
        yield f"{report['signal']} · {report['arch']} · {len(group)} occurrence(s)"
        for index in group:
            item = data["reports"][index]
            status = "" if item["complete"] else " [incomplete]"
            yield f"  {item['file']}{status} · {item['resolved']}/{len(item['frames'])} resolved"
            for i, frame in enumerate(item["frames"]):
                label = frame["function"] or "??"
                if frame["source"]:
                    label += " · " + frame["source"]
                yield f"  {i:02}  {frame['module']} {frame['address']}  {label}"


def cli():
    parser = argparse.ArgumentParser(prog="tenon crash", description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    save = commands.add_parser("symbols", help="archive symbols from unstripped ELF images")
    save.add_argument("images", nargs="+", type=Path)
    save.add_argument("-o", "--output", type=Path, required=True, help="private symbol directory")
    view = commands.add_parser("report", help="resolve a local .tncrash report or compare several")
    view.add_argument("files", nargs="+", type=Path)
    view.add_argument("--symbols", type=Path, action="append", default=[], help="private symbol directory")
    view.add_argument("--image", type=Path, action="append", default=[], help="matching unstripped ELF")
    view.add_argument("--json", action="store_true")
    view.add_argument("-o", "--output", type=Path, help="new .txt, .json or .html file")
    view.add_argument("--require-symbols", action="store_true", help="return 77 on an incomplete report or unresolved focus function")
    args = parser.parse_args()
    if args.action == "symbols":
        for path in args.images:
            key, saved = archive(path, args.output)
            print(f"{path.name}  {key}  {saved}")
        return 0
    if len(args.files) > 256:
        raise ValueError("Pass at most 256 reports per invocation")
    reports = [read(path) for path in args.files]
    symbolize(reports, args.symbols, args.image)
    data = summary(reports)
    suffix = args.output.suffix.lower() if args.output else ".json" if args.json else ".txt"
    if args.json and suffix != ".json":
        raise ValueError("--json needs a .json destination")
    if suffix == ".json":
        result = json.dumps(data, ensure_ascii=False, indent=2)
    elif suffix == ".html":
        from viewer import page
        result = page(data)
    elif suffix == ".txt":
        result = "\n".join(formatted(data))
    else:
        raise ValueError("Choose a .txt, .json or .html report")
    if args.output:
        with args.output.open("x", encoding="utf-8") as stream:
            stream.write(result + "\n")
    else:
        print(result)
    if args.require_symbols and any(not r["complete"] or not r["frames"][r["focus"]]["function"]
                                    for r in reports):
        return 77
    return 0


if __name__ == "__main__":
    try:
        sys.exit(cli())
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print(f"Tenon crash: {error}", file=sys.stderr)
        sys.exit(2)
