"""Package Tenon films and engine-developed previews for local review."""
import argparse
from base64 import b64encode
from hashlib import sha256
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import zlib

from analysis import analyze, BAND, PLANES, RAMP
from captures import previous, compare, MAX_BYTES

ROOT = Path(__file__).resolve().parent
LAYERS = ("depth", "normal", "albedo", "roughness", "motion", "id", "specular_distance")
TITLE = ("linear", "aces", "reinhard", "filmic")
SCRIPTS = ("probe.js", "stage.js", "captures.js", "viewer.js")


def arguments():
    parser = argparse.ArgumentParser(prog="tenon film", allow_abbrev=False)

    class Shot(argparse.Action):
        def __call__(self, parser, args, value, option_string=None):
            if self.dest in ("first", "add"):
                args.shots.append({"file": Path(value)})
            elif not args.shots or self.dest in args.shots[-1]:
                parser.error(f"{option_string} belongs after a single source film")
            else:
                args.shots[-1][self.dest] = value if self.dest == "label" else Path(value)

    parser.set_defaults(shots=[])
    parser.add_argument("engine", help=argparse.SUPPRESS)
    parser.add_argument("first", action=Shot, metavar="INPUT.exr|PNG")
    parser.add_argument("--review", action="store_true", required=True)
    parser.add_argument("--add", action=Shot, metavar="INPUT.exr|PNG", help="begin a new shot")
    parser.add_argument("--label", action=Shot, help="name the current shot")
    parser.add_argument("--reference", action=Shot, metavar="BASE", help="compare with a raw film or baseline PNG")
    parser.add_argument("--previous", action=Shot, metavar="OLD.png", help="previous RGB preview")
    parser.add_argument("--pixels", action="store_true", help="embed raw film channels or original RGBA8 pairs")
    parser.add_argument("--tolerance", type=int, help="PNG channel tolerance in [0,255], default 0")
    parser.add_argument("--max-changed", type=int, help="fail if more PNG pixels exceed tolerance")
    parser.add_argument("--json", action="store_true", help="print machine-readable PNG measurements")
    parser.add_argument("-o", "--output", required=True, type=Path)
    args = parser.parse_args()
    if args.output.suffix.lower() != ".html":
        parser.error("supply -o FILE.html")
    args.png = args.shots[0]["file"].suffix.lower() == ".png"
    if any((s["file"].suffix.lower() == ".png") != args.png for s in args.shots):
        parser.error("review PNG captures and raw films separately")
    if not args.png and (args.tolerance is not None or args.max_changed is not None or args.json):
        parser.error("--tolerance, --max-changed and --json require PNG captures")
    if args.tolerance is not None and not 0 <= args.tolerance <= 255:
        parser.error("--tolerance must be an integer in [0,255]")
    if args.max_changed is not None and not 0 <= args.max_changed <= 16777216:
        parser.error("--max-changed must be an integer in [0,16777216]")
    return args


def invoke(engine, path, *options):
    if not path.is_file():
        raise ValueError(f"expected a film file at {path}")
    run = subprocess.run([engine, "film", path.absolute(), *options], text=True, capture_output=True)
    if run.returncode:
        raise ValueError(run.stderr or "film development failed")
    return run.stdout


def build(engine, item, folder, pixels):
    path, reference = item["file"], item.get("reference")
    info = json.loads(invoke(engine, path, "--info"))
    w, h = info["width"], info["height"]
    total = info["spp"]*info["strata"]**2
    encode = lambda data: b64encode(data).decode("ascii")
    label = item.get("label", path.stem).strip()
    if not label or len(label) > 160:
        raise ValueError("use a label of 1..160 characters")
    images, target = {}, None
    if "previous" in item:
        images["previous"] = encode(previous(item["previous"], w, h))
    if reference:
        meta = json.loads(invoke(engine, reference, "--info"))
        if (w, h) != (meta["width"], meta["height"]):
            raise ValueError("reference and source must have equal internal dimensions")
        target = meta["spp"]*meta["strata"]**2
    # Develop with the same look and no screen-space transforms on all three.
    args = ["--neutral", "--tone", TITLE[info["tone"]], "--exposure", str(info["displayEV"]),
            "--grade-ev", str(info["gradeEV"])]
    for field in ("contrast", "saturation", "temperature", "vignette", "bloom"):
        args.extend((f"--{field}", str(info[field])))
    tmp = folder / "view.png"
    aovs = folder / "guides"
    for name, film in (("raw", path), ("filtered", path), ("reference", reference)):
        if film:
            opts = ["--aov-dir", aovs, "--aov-format", "png"] if name == "raw" else []
            kernel = "atrous" if name == "filtered" else "off"
            invoke(engine, film, *args, "--denoiser", kernel, *opts, "-o", tmp)
            images[name] = encode(tmp.read_bytes())
    for layer in LAYERS:
        images[layer] = encode((aovs / (layer+".png")).read_bytes())
    pfm = folder / "filtered.pfm"
    if reference:
        invoke(engine, path, "--neutral", "--denoiser", "atrous", "-o", pfm)
    extra, noise = analyze(path, reference, pfm, w, h, total, pixels)
    if noise:
        images["noise"] = encode(noise)
    return dict(label=label, info=info, count=total, target=target, images=images, **extra)


def digest(text):
    return "'sha256-" + b64encode(sha256(text.encode("utf-8")).digest()).decode("ascii") + "'"


def package(args):
    style = (ROOT / "film.css").read_text(encoding="utf-8")
    script = "\n".join((ROOT / f).read_text(encoding="utf-8") for f in SCRIPTS)
    shell = (ROOT / "index.html").read_text(encoding="utf-8")
    shell = shell.replace("script-src 'self'", "script-src " + digest(script))
    shell = shell.replace("style-src 'self'", "style-src " + digest(style))
    shell = shell.replace('<link rel="stylesheet" href="film.css">', f"<style>{style}</style>")
    shell = shell.replace("<!--viewer-->", f"<script>{script}</script>")
    before, after = shell.split("<!--records-->")
    reports = []
    out = args.output
    if out.exists() or out.is_symlink():
        raise ValueError("choose a new .html file")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as root:
        stage = Path(root) / "review.html"
        with stage.open("w", encoding="utf-8", newline="\n") as f:
            f.write(before)
            meta = dict(planes=PLANES, ramp=RAMP, band=BAND)
            f.write(json.dumps(meta)[:-1] + ',"shots":[')
            for i, item in enumerate(args.shots):
                if args.png:
                    shot = compare(args, item)
                    reports.append(dict(label=shot["label"], **shot["info"]))
                else:
                    shot = build(args.engine, item, Path(root), args.pixels)
                if i:
                    f.write(",")
                encoded = json.dumps(shot, ensure_ascii=True, allow_nan=False, separators=(",", ":"))
                f.write(encoded.replace("<", r"\u003c"))
                if f.tell() > MAX_BYTES:
                    raise ValueError("review exceeds 256 MiB, omit --pixels or split the shots")
                del shot, encoded
            f.write("]}" + after)
        os.link(stage,out)
    failed = any(r["passed"] is False for r in reports)
    if args.json:
        print(json.dumps(dict(schema=1, captures=reports, failed=failed), ensure_ascii=False))
    else:
        for i, r in enumerate(reports, 1):
            status = {None:"review", True:"pass", False:"fail"}[r["passed"]]
            print(f"Tenon | capture {i} | changed {r['changed']} | max {r['maximum']} | {status}")
        print(f"Tenon film | {len(args.shots)} | {out}")
    return int(failed)


if __name__ == "__main__":
    try:
        raise SystemExit(package(arguments()))
    except (ValueError, OSError, EOFError, OverflowError, struct.error, zlib.error) as error:
        print(f"Tenon: {error}", file=sys.stderr)
        raise SystemExit(2)
