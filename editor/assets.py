"""Offline reference queries, shared by tenon assets, the editor and Studio."""
import argparse
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

from library.graph import Graph

WEB = Path(__file__).resolve().parent / "library"


def report(graph):
    markup = (WEB / "graph.html").read_text("utf-8")
    script = "\n".join((WEB / part).read_text("utf-8") for part in ("graph.js", "world-map.js"))
    digest = b64encode(sha256(script.encode()).digest()).decode("ascii")
    style = (WEB / "graph.css").read_text("utf-8")
    data = json.dumps(graph, ensure_ascii=True, separators=(",", ":")).replace("<", "\\u003c")
    return markup.replace("{{HASH}}", digest).replace("{{CSS}}", style).replace(
        "{{JS}}", script).replace("{{DATA}}", data).encode()


def main():
    parser = argparse.ArgumentParser(prog="tenon assets", description="Audit static references in a Tenon project")
    parser.add_argument("app", help=argparse.SUPPRESS)
    parser.add_argument("project", type=Path)
    parser.add_argument("-o", "--output", type=Path, help="save a graph report, .tnw index or .zip asset pack")
    parser.add_argument("--json", action="store_true", help="write graph JSON to stdout")
    parser.add_argument("--strict", action="store_true", help="fail on missing or invalid references")
    parser.add_argument("--rebuild", action="store_true", help="refresh changed tenon.imports outputs first")
    parser.add_argument("--world", type=Path, help="fill region file lists and save a .tnw index")
    parser.add_argument("--partition", type=Path, help="divide a static .tnm scene into regions with distant models")
    for key in ("cell", "near", "far", "ratio", "error", "budget-kib", "models-kib"):
        parser.add_argument("--" + key, type=int if key.endswith("kib") else float,
                            help=f"set {key} for --partition")
    parser.add_argument("--tier", nargs=3, type=float, action="append", metavar=("DISTANCE", "RATIO", "ERROR"),
                        help="add a coarser level of distance-based cell clusters (up to three times)")
    parser.add_argument("--carry", nargs=2, metavar=("NAME", "CHANNELS"), action="append",
                        help="retain local, world, motion, local-only, world-only, motion-only or enabled state across regions")
    parser.add_argument("--always", action="append", help="keep an entity resident (repeatable)")
    parser.add_argument("--stream", action="store_true", help="include the grid in tenon.stream")
    parser.add_argument("--why", help="list all direct and indirect referrers to a project-relative path")
    parser.add_argument("--move", nargs=2, metavar=("SOURCE", "DEST"), help="move a project file or directory and update references")
    parser.add_argument("--pack", metavar="ENTRY", action="append", help="package an asset and dependencies, repeatable")
    parser.add_argument("--with-sources", action="store_true", help="include upstream import rules and source assets")
    parser.add_argument("--unpack", metavar="PACK.zip", type=Path, help="import an asset pack with its dependencies")
    parser.add_argument("--namespace", metavar="NAME", help="import assets under NAME/ and prefix prefab keys with NAME_")
    parser.add_argument("--dry-run", action="store_true", help="preview a move, asset import or grid build")
    parser.add_argument("--rewrite-literals", action="store_true", help="include unambiguous Bid path literals")
    args = parser.parse_args()
    root = args.project.resolve(strict=True)
    if not all((root / name).is_file() for name in ("main.bid", "bid.mod")):
        parser.error("expected a Bid project with main.bid and bid.mod")
    options = {key: vars(args)[key] for key in ("cell", "near", "far", "ratio", "error", "budget_kib",
                                                "models_kib", "always") if vars(args)[key] is not None}
    if args.carry:
        from library.carry import channels
        options["carry"] = [channels(*pair) for pair in args.carry]
    if args.tier:
        options["tiers"] = [dict(distance=d, ratio=r, error=e) for d, r, e in args.tier]
    if args.partition:
        from library.grid_build import bake
        if (not args.output or args.world or args.move or args.why or args.rebuild or args.pack or args.unpack
                or args.namespace is not None or args.with_sources or args.rewrite_literals or args.strict):
            parser.error("--partition expects a level path and -o FILE.tnw")
        result = bake(args.app, root, args.partition, args.output, dict(options, stream=args.stream),
                      preview=args.dry_run)
        if args.json:
            print(json.dumps(result, ensure_ascii=False))
        else:
            mode = "preview" if args.dry_run else "built"
            s = result["world"]["grid"]["totals"]
            print(f"Tenon | {mode} {result['path']} | {s['cells']} cells | {s['regions']} regions"
                  f" | {s['proxies']} proxies | {s['original']} → {s['distant']} proxy triangles")
        return 0
    if options or args.stream:
        parser.error("grid options require --partition")
    if args.namespace is not None and not (args.unpack and args.namespace):
        parser.error("--namespace requires --unpack and a non-empty name")
    if args.with_sources and not args.pack:
        parser.error("--with-sources requires --pack")
    if args.pack or args.unpack:
        from library import asset_packs
        if (args.move or args.world or args.why or args.rebuild or args.rewrite_literals or args.strict
                or bool(args.pack) == bool(args.unpack)):
            parser.error("choose only one asset operation")
        if args.pack:
            if not args.output or args.dry_run:
                parser.error("--pack requires -o PACK.zip")
            result = asset_packs.export(args.app, root, args.pack, args.output, args.with_sources)
            text = f"Tenon | {result['count']} files | {result['size']:,} bytes | {args.output}"
        else:
            if args.output:
                parser.error("--unpack writes to the project")
            result = asset_packs.install(args.app, root, args.unpack, args.dry_run, namespace=args.namespace or "")
            text = ("Tenon | " + ("preview" if args.dry_run else "imported") +
                    f" | {len(result['add'])} new | {len(result['reuse'])} reused | {len(result['update'])} lists")
        if args.json:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        else:
            print(text)
            for key in ("files", "add", "reuse", "update"):
                for name in result.get(key, []):
                    print(f"  {key} {name}")
        return 0
    if args.move:
        from library.moves import move
        if args.output or args.why or args.world or args.rebuild:
            parser.error("--move is a separate operation")
        result = move(args.app, root, *args.move, preview=args.dry_run, literals=args.rewrite_literals)
        if args.json:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        else:
            action = "preview" if args.dry_run else "moved"
            print(f"Tenon | {action} {result['source']} → {result['destination']}")
            print(f"{result['moved']} files, {result['references']} referrers, {result['literals']} Bid path literals")
            for name in result["files"]:
                print(f"  {name}")
        return 0
    if args.dry_run or args.rewrite_literals:
        parser.error("--dry-run requires --move or --unpack, --rewrite-literals requires --move")
    if args.rebuild:
        from library.reimport import prepare
        prepare(root, args.app, log=lambda line:print(line, file=sys.stderr if args.json else sys.stdout))
    if args.world:
        from library.worlds import write
        if not args.output or args.why or args.json or args.strict:
            parser.error("--world expects a template path and -o FILE.tnw")
        graph = Graph(args.app, root, root / "assets")
        write(root, graph.scan(), args.world, args.output, graph.layouts)
        print(f"Tenon | world index {args.output}")
        return 0
    if args.output and (args.output.suffix not in (".html", ".json") or args.output.is_symlink()):
        parser.error("expected a .json or .html output file")
    data = Graph(args.app, root, root / "assets").scan()
    if args.strict:
        from library import effects, rigs
        rigs.validate(args.app, root, data)
        effects.validate(args.app, root, data)
    if args.why:
        if args.why not in {item["id"] for item in data["nodes"]}:
            parser.error("unknown asset (use a project-relative path)")
        seen, work, found = set(), [args.why], []
        inbound = {}
        for edge in data["edges"]:
            inbound.setdefault(edge["to"], []).append(edge)
        while work:
            item = work.pop()
            if item not in seen:
                seen.add(item)
                for e in inbound.get(item, []):
                    if e["from"] != item:
                        found.append(e)
                        work.append(e["from"])
        data["why"] = found
    raw = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.write_bytes(report(data) if args.output.suffix == ".html" else raw.encode())
    errors = sum(item["level"] == "error" for item in data["issues"])
    if args.json:
        print(raw, end="")
    else:
        for edge in data.get("why", []):
            print(f"{edge['from']}:{edge['line']} {edge['entity']} {edge['field']} -> {edge['to']}")
        for issue in data["issues"]:
            print(f"{issue['level']} {issue['file']}:{issue['line']} {issue['detail']}")
        print(f"Tenon | {len(data['nodes'])} files | {len(data['edges'])} references | {errors} errors")
    return 1 if args.strict and errors else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as error:
        sys.exit(f"Tenon: {error}")
