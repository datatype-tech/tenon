"""Bundle the offline viewer and optional Tenon traces into one movable page."""
import argparse
from base64 import b64encode
from hashlib import sha256
import json
import os
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parent
MAX_BYTES = 64 * 1024 * 1024
SCRIPTS = ("timing.js", "pacing.js", "trace.js", "timeline.js", "tile-users.js", "tiles.js", "details.js", "pacing-view.js", "viewer.js")


def capture(path):
    if not path.is_file() or path.stat().st_size > MAX_BYTES:
        raise ValueError(f"expected a regular JSON file up to 64 MiB: {path}")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        events = raw.get("traceEvents")
        samples = raw.get("samples")
        if (isinstance(events, list) and any(isinstance(e, dict) and e.get("cat") == "tenon" for e in events)
                or isinstance(samples, list) and samples and raw.get("version") == 1):
            return {"name": path.name, "data": raw}
    raise ValueError(f"expected a Tenon frame trace: {path}")


def digest(text):
    return "'sha256-" + b64encode(sha256(text.encode("utf-8")).digest()).decode("ascii") + "'"


def page(files, metric):
    # A trace may include arbitrary game titles. Never make those strings part
    # of the executable script, HTML markup or style sheet.
    data = {"files": [capture(path) for path in files], "metric": metric}
    encoded = json.dumps(data, ensure_ascii=True, allow_nan=False, separators=(",", ":")).replace("<", r"\u003c")
    template = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "frames.css").read_text(encoding="utf-8")
    script = "\n".join((ROOT / name).read_text(encoding="utf-8") for name in SCRIPTS)
    template = template.replace("style-src 'self'", "style-src " + digest(css))
    template = template.replace("script-src 'self'", "script-src " + digest(script))
    template = template.replace('<link rel="stylesheet" href="frames.css">', f"<style>{css}</style>")
    for name in SCRIPTS:
        template = template.replace(f'<script defer src="{name}"></script>', "")
    payload = f'<script type="application/json" id="capture">{encoded}</script>'
    return template.replace("</body>", payload + "\n<script>" + script + "</script>\n</body>")


def main():
    parser = argparse.ArgumentParser(prog="tenon frames", description=__doc__, allow_abbrev=False)
    parser.add_argument("records", nargs="*", metavar="TRACE.json", type=Path)
    parser.add_argument("-o", "--output", required=True, metavar="REPORT.html", type=Path)
    parser.add_argument("--metric", default="host", choices=(
        "host", "interval", "gpuTrace", "gpuFill", "gpuPost", "triangles", "retainedTriangles",
        "nodes", "treeDepth", "leaf", "active", "queued", "resident", "decoded", "received",
        "textureSent", "textureCopied", "buffers", "written", "wasm", "gpuSlots", "gpuHits", "gpuEvicted",
        "pipelineCount", "pipelineValid", "pipelineBytes", "pipelineHits", "pipelineTime",
        "gpuLimit", "gpuAllocated", "gpuFixed", "gpuBinding", "heapUsage", "heapBudget", "mipBytes",
        "mipBudget", "mipRead", "mipUp", "mipDown", "mipErrors", "tileCount", "tileWaiting", "tileLimited",
        "tileSampled", "tilePrioritized", "tileFeedback", "regionReuse", "regionSaved",
        "modelHits", "modelSaved", "modelBytes", "modelBudget", "modelMisses", "modelDrops", "reusedVertices",
        "streamSources", "streamRequests", "streamResident", "streamErrors",
        "vertexWrite", "regionTime", "regionBytes", "regionTotal", "gpuBuild", "gpuTexture",
        "gpuFilter", "gpuGuides", "gpuInput", "gpuSR", "gpuRR", "gpuTone", "gpuHud", "gpuHudUpload", "gpuDownload", "gpuGeneration",
        "rtInstances", "rtBuilt", "rtReused", "rtBuiltFaces", "rtReusedFaces", "rtEvicted",
        "rtInactive", "rtTop", "rtGrouped", "rtRefit",
        "gpuBatches", "gpuFilmRead", "gpuInputUpload", "gpuOutputRead", "gpuComputeThreads", "gpuFilterThreads",
        "sentReal", "sentGenerated", "sentRedraw", "sentMiss", "seenImages", "queueBlock", "queueGap", "screenGap",
        "dlssFrame", "dlssMs", "dlssTarget", "frameLimit", "frameMultiplier", "generated", "totalGenerated",
        "generationMs", "frameTarget", "dlssRows", "dlssResets",
        "gpuBlit", "gpuTiles", "gpuEvaluations", "gpuBlits", "nvSim", "nvSubmit", "nvGpu",
        "nvInput", "nvDriver", "nvQueue", "nvPresentTime", "rays", "width", "height", "filmPixels"))
    args = parser.parse_args()
    output = args.output
    if len(args.records) > 2 or output.suffix.lower() != ".html":
        parser.error("expected zero, one or two records and a new .html output")
    try:
        html = page(args.records, args.metric)
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent) as tmp:
            tmp.write(html)
            tmp.flush()
            os.link(tmp.name, output)
    except (OSError, ValueError, RecursionError) as exc:
        parser.error(str(exc))
    print(f"Tenon frame viewer | {len(args.records)} records | {output}")


if __name__ == "__main__":
    main()
