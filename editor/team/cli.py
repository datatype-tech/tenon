"""Offline collaboration CLI for the full Tenon SDK."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE / "publish")]
from team import exchange, packet, review, storage, transaction  # noqa: E402


def arguments():
    parser = argparse.ArgumentParser(prog="tenon team", description="Review and integrate saved project changes.")
    parser.add_argument("app", type=Path, help=argparse.SUPPRESS)
    actions = parser.add_subparsers(dest="action", required=True)
    for name, help_text in (
            ("base", "Record a shared starting point before editing files"),
            ("list", "List local checkpoints, received changes and undo records"),
            ("status", "Compare against a checkpoint or another project"),
            ("export", "Share selected saved changes and their merge ancestors"),
            ("review", "Compare a change bundle without modifying project files"),
            ("apply", "Apply a reviewed version, preserving an undo record"),
            ("undo", "Restore a transaction unless its results have changed")):
        cmd = actions.add_parser(name, help=help_text, description=help_text)
        cmd.add_argument("project", type=Path)
        cmd.add_argument("--json", action="store_true")
        if name in ("base", "export"):
            cmd.add_argument("--label", required=True, help="Checkpoint name or change summary")
        if name in ("status", "export"):
            cmd.add_argument("--base", required=True, help="Checkpoint ID or original project folder")
        if name == "export":
            cmd.add_argument("--include", action="append", metavar="PATH", help="Exact relative file, repeatable")
            cmd.add_argument("-o", "--output", type=Path, required=True, metavar="CHANGE.tnchange")
        if name in ("review", "apply"):
            cmd.add_argument("bundle", type=Path)
        if name == "review":
            cmd.add_argument("-o", "--output", type=Path, metavar="PLAN.json")
            cmd.add_argument("--path", help="Show source and conflict details for a single changed file")
        if name == "apply":
            cmd.add_argument("--plan", type=Path, required=True, help="The JSON review with any choices filled in")
            cmd.add_argument("--keep", action="append", default=[], help="Keep a local file")
            cmd.add_argument("--take", action="append", default=[], help="Accept an entire incoming file")
        if name == "undo":
            cmd.add_argument("id", help="Transaction ID from apply or list")
    return parser.parse_args()


def execute(args):
    root = storage.project(args.project.resolve(strict=True))
    action = args.action
    if action == "list":
        return exchange.records(root)
    if action == "base":
        with storage.exclusive(root):
            return exchange.create(root, args.label)
    if action == "undo":
        return transaction.undo(args.app, root, args.id)
    if action in ("status", "export"):
        if storage.history.valid(args.base):
            base = exchange.baseline(root, args.base)
        else:
            base = exchange.checkpoint(Path(args.base).resolve(strict=True), "Original")
        if action == "status":
            return exchange.status(root, base)
        bundle = exchange.export(root, base, args.label, args.include)
        if args.output.suffix != ".tnchange":
            raise ValueError("请选择 .tnchange 协作包")
        bundle.write(args.output)
        return {"path": str(args.output), "count": len(bundle.rows), "size": args.output.stat().st_size}
    bundle = packet.read(args.bundle)
    if action == "review":
        doc, _ = review.inspect(args.app, root, bundle, detail=args.path)
        if args.output:
            if args.path or args.output.suffix.lower() != ".json":
                raise ValueError("请用完整审阅生成 .json 计划")
            with args.output.open("x", encoding="utf-8") as stream:
                json.dump(doc, stream, ensure_ascii=False, indent=2)
                stream.write("\n")
        return doc
    if args.plan.stat().st_size > packet.MAX_INDEX:
        raise ValueError("计划超过 16 MiB")
    doc = json.loads(args.plan.read_text(encoding="utf-8"))
    if (not isinstance(doc, dict) or not isinstance(doc.get("choices"), dict) or
            set(args.keep) & set(args.take) or "detail" in doc):
        raise ValueError("审阅计划或选择无效")
    choices = doc["choices"]
    choices.update(dict.fromkeys(args.keep, "local"))
    choices.update(dict.fromkeys(args.take, "incoming"))
    return transaction.apply(args.app, root, bundle, doc.get("version"), choices)


def main():
    args = arguments()
    try:
        result = execute(args)
    except (ValueError, OSError, RecursionError, subprocess.SubprocessError) as error:
        print(f"Tenon team · {error}", file=sys.stderr)
        return 1
    if args.json or "files" not in result or "detail" in result:
        print(json.dumps(result, ensure_ascii=False, indent=None if args.json else 2))
    else:
        for item in result["files"]:
            print(f"{item['action']:10} {item['path']}")
        print(f"{len(result['files'])} file(s), {result.get('pending', 0)} unresolved")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
