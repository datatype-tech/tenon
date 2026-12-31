"""Bundle the local editor report reader as a single offline HTML file."""
import argparse
from base64 import b64encode
from pathlib import Path
import json
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "editor/ide/web"
HERE = Path(__file__).with_name("review")
MODULES = ("core", "icons", "json-data", "report-panel", "device-evidence", "device-sheet", "graphics-data",
           "benchmark-evidence", "benchmark-series", "benchmark-sheet", "benchmark-budget", "budget-sheet",
           "dialogs", "image-view", "graphics-split", "native-picture", "native-difference", "native-sequence",
           "zip-layout", "frame-reader", "frame-score", "frame-quality", "frame-region", "frame-heat",
           "frame-report", "frame-import")
STYLES = ("base", "device-reports", "benchmark-sheet", "budget-sheet",
          "dialogs", "image-view", "graphics", "native-review")


def examples(paths, expected):
    """Attach only intentionally selected JSON files, without their local folder names."""
    if not paths:
        return []
    limit = 2 if expected == "tenon.device-check.v1" else 20
    if len(paths) > limit:
        raise ValueError("Too many examples")
    files = []
    for file in paths:
        if file.suffix.lower() != ".json" or file.stat().st_size > 256 * 1024:
            raise ValueError("Expected JSON files up to 256 KiB")
        data = file.read_text(encoding="utf-8")
        kind = json.loads(data)["format"]
        if kind != expected and not (expected == "tenon.benchmark.v1" and kind == "tenon.benchmark-series.v1"):
            raise ValueError("Unexpected report format")
        files.append([file.name, data])
    return files


def bundle(tool):
    """Use the editor's readers, charts and pixel tools without the full IDE or vendor bundle."""
    with tempfile.TemporaryDirectory(prefix="tenon-report-") as name:
        folder = Path(name)
        for module in MODULES:
            shutil.copyfile(WEB / (module + ".js"), folder / (module + ".js"))
        for module in ("vendor", "project-language", "page"):
            shutil.copyfile(HERE / (module + ".js"), folder / (module + ".js"))
        js = subprocess.check_output([tool, "page.js", "--bundle", "--minify", "--target=es2022",
                                      "--format=iife", "--external:./sample.js", "--charset=utf8", "--legal-comments=inline"], cwd=name)
        if b"</script" in js.lower() or b"import(" in js or b"fetch(" in js:
            raise ValueError("Viewer is not self-contained")
        return js.decode("utf-8")


def library_assets(doc, folder):
    """Keep the library's same-origin policy. All executable code and styles live in external files."""
    folder.mkdir(parents=True, exist_ok=True)
    head, body = doc.split("<style>", 1)
    style, body = body.split("</style>", 1)
    before, app = body.rsplit("<script>\n", 1)
    script, after = app.split("</script>", 1)
    if not script.endswith("change()\n"):
        raise ValueError("Missing report viewer entry point")
    script = script.removesuffix("change()\n") + (HERE / "library.js").read_text(encoding="utf-8")
    header = "\n".join(line for line in head.splitlines() if "http-equiv" not in line)
    link = '<link rel="stylesheet" href="frame-review.css">'
    start = '<script src="frame-review.js"></script>'
    markup = header + "\n" + link + before + start + after
    (folder / "frame-review.html").write_text(markup, encoding="utf-8")
    (folder / "frame-review.css").write_text(style, encoding="utf-8")
    (folder / "frame-review.js").write_text(script, encoding="utf-8")


def create(tool, checks, timings, target, library=None):
    """Prepare an offline document that makes no network requests or persistent writes."""
    data = {"device": examples(checks, "tenon.device-check.v1"),
            "timings": examples(timings, "tenon.benchmark.v1")}
    style = "\n".join((WEB / (file + ".css")).read_text(encoding="utf-8") for file in STYLES)
    style += "\n" + (HERE / "page.css").read_text(encoding="utf-8")
    doc = (HERE / "page.html").read_text(encoding="utf-8")
    logo = (ROOT / "artifacts/tenon-mark-dark.svg").read_bytes()
    code = bundle(tool)
    doc = doc.replace("@@LOGO@@", b64encode(logo).decode("ascii")).replace("@@STYLE@@", style)
    doc = doc.replace("@@EXAMPLES@@", b64encode(json.dumps(data).encode()).decode("ascii"))
    doc = doc.replace("@@LICENSE@@", (ROOT / "LICENSE").read_text(encoding="utf-8"))
    doc = doc.replace("@@APP@@", code)
    if target.suffix.lower() != ".html" or "@@" in doc:
        raise ValueError("Expected complete HTML and a .html output")
    if library:
        if checks or timings:
            raise ValueError("The bundled library must not contain sample reports")
        library_assets(doc.replace("data:image/svg+xml;base64," + b64encode(logo).decode("ascii"), "mark.svg"), library)
    target.parent.mkdir(exist_ok=True, parents=True)
    target.write_text(doc, encoding="utf-8", newline="\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--esbuild", type=Path, required=True)
    parser.add_argument("--device", type=Path, nargs="*")
    parser.add_argument("--benchmark", type=Path, nargs="*")
    parser.add_argument("--library", type=Path, help="Also emit same-origin files for Tenon Games")
    parser.add_argument("-o", "--output", type=Path, required=True)
    args = parser.parse_args()
    create(args.esbuild.resolve(strict=True), args.device, args.benchmark, args.output, args.library)


if __name__ == "__main__":
    main()
