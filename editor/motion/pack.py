"""Build a standalone graph authoring tool from a real animated model."""
import argparse
import json
from pathlib import Path
import subprocess
import sys


def embedded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"),
                      allow_nan=False).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def main():
    parser = argparse.ArgumentParser(prog="tenon motion", description=__doc__,
                                     epilog="Validate a graph with tenon motion MODEL.glb --check FILE.tnam")
    parser.add_argument("engine", help=argparse.SUPPRESS)
    parser.add_argument("model", type=Path)
    parser.add_argument("--graph", type=Path, help="initial .tnam state graph")
    parser.add_argument("-o", "--output", type=Path, required=True, help="output .html file")
    args = parser.parse_args()
    if args.model.suffix.lower() not in (".glb", ".gltf") or args.output.suffix.lower() != ".html":
        parser.error("expected a .glb or .gltf model and an .html output")
    if args.output.is_symlink() or args.output.resolve() in (p.resolve() for p in (args.model, args.graph) if p):
        parser.error("choose a separate output file")
    folder = Path(__file__).parent

    def load(name):
        return (folder / name).read_text(encoding="utf-8")

    def engine(*flags):
        result = subprocess.run([args.engine, "motion", args.model, *flags], stdout=subprocess.PIPE, timeout=90)
        if result.returncode:
            raise ValueError("model or graph validation failed")
        return result.stdout

    try:
        graph = None
        if args.graph:
            engine("--check", args.graph)
            graph = json.loads(args.graph.read_bytes())
        model = json.loads(engine("--describe"))
        model["title"] = args.model.name
        if graph is None:
            graph = {"version": 1, "entry": "Start", "states": [{"name": "Start", "clip": model["clips"][0]["name"]}],
                     "transitions": []}
        parts = ["model", "stage", "graph", "inspector", "editor"]
        rules = load("rules.js").replace("export const ", "const ").replace("export function ", "function ")
        code = rules + "\n" + "\n".join(load(part + ".js") for part in parts)
        page = load("index.html").replace("/*STYLE*/", load("layout.css")).replace("/*SCRIPT*/", code)
        page = page.replace("/*DATA*/", embedded({"model": model, "graph": graph}))
        args.output.write_text(page, encoding="utf-8")
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        parser.error(str(error))
    print("Tenon motion |", args.output, "|", len(model["clips"]), "clips")


if __name__ == "__main__":
    main()
