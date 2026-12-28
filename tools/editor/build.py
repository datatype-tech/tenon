"""Reproduce the SDK's offline browser dependency bundle, including license texts."""
import argparse
from pathlib import Path
import json
import shutil
import subprocess
import tempfile

SOURCE = Path(__file__).resolve().parent
DEST = SOURCE.parents[1] / "editor/ide/web"


def generate(folder):
    for name in ["package.json", "package-lock.json", "api.mjs", "mux.mjs"]:
        shutil.copyfile(SOURCE / name, folder / name)
    subprocess.run(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=folder, check=True)
    packages = set()
    for entry, output in [("api.mjs", "vendor.js"), ("mux.mjs", "mux.js")]:
        subprocess.run(["node_modules/.bin/esbuild", entry, "--bundle", "--format=esm", "--legal-comments=none",
                        "--target=es2022", "--supported:template-literal=false", "--minify",
                        "--metafile=inputs.json", f"--outfile={output}"], cwd=folder, check=True)
        for path in json.loads((folder / "inputs.json").read_bytes())["inputs"]:
            if path.startswith("node_modules/"):
                parts = path.split("/")
                packages.add("/".join(parts[:3 if parts[1].startswith("@") else 2]))
    texts = []
    for package in sorted(packages):
        root = folder / package
        info = json.loads((root / "package.json").read_bytes())
        license_file = next(p for p in root.iterdir() if p.name.lower() in {"license", "license.md", "license.txt"})
        if info["name"] == "mediabunny":
            texts += ["Source for Mediabunny in mux.js (unmodified package, src/):",
                      f"https://registry.npmjs.org/mediabunny/-/mediabunny-{info['version']}.tgz", ""]
        texts += [f"{info['name']} {info['version']} ({info['license']})", license_file.read_text().strip(), ""]
    (folder / "notices.txt").write_text("\n".join(texts))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="tenon-ide-") as temp:
        folder = Path(temp)
        generate(folder)
        for name in ["vendor.js", "mux.js", "notices.txt"]:
            if args.check:
                if (folder / name).read_bytes() != (DEST / name).read_bytes():
                    raise SystemExit(f"Run python3 tools/editor/build.py to update {name}")
            else:
                shutil.copyfile(folder / name, DEST / name)


if __name__ == "__main__":
    main()
