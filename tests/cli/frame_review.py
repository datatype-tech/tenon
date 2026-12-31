"""Build and exercise the optional offline reader using the editor's own test reports."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile
from image_fixture import png


ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "tests/portable"
SCRIPT = ROOT / "tools/editor/frame_review.py"
SAMPLES = """
import {sample} from './ide_benchmark_reports.mjs'
import {record} from './ide_device_reports.mjs'
import {seriesFixture} from './ide_series.mjs'
console.log(JSON.stringify([sample(),seriesFixture(sample),record(true),record(false)]))
"""


def archive(folder, device):
    """Create two real frames and one optional inserted frame using the game archive format."""
    kind = "device" if device else "native"
    target = folder / f"Tenon-test-4-{kind}-frames.zip"
    items = []
    report = dict(version=1, width=64, height=36, backend="dlss" if device else "compute", orbit=False, rendered=2,
                  generated=int(device), stride=1, images="rendered-and-generated" if device else "rendered", items=items)
    with ZipFile(target, "w") as files:
        for index, inserted in [(0, False), (1, True), (1, False)]:
            if inserted and not device:
                continue
            name = f"frame_{index:06d}" + (".g1" if inserted else "") + ".png"
            rgb = [80 if device else 40, 24+index*92, 130 if inserted else 230]
            files.writestr(name, png(64, 36, rgb*64*36, 3))
            slot = dict(slot=1, slots=1, source="generated", input=None) if inserted else dict(source="rendered", input="64x36")
            items.append(dict(index=index, file=name, ms=None, **slot))
        files.writestr("review.json", json.dumps(report))
    return target


def game_reference(folder, original):
    """Keep just the first and final intervals, including the generated image at tick 93."""
    device = folder / "Tenon-test-5-device-frames.zip"
    base = folder / "Tenon-test-5-reference-frames.zip"
    with ZipFile(original) as files:
        source = json.loads(files.read("review.json"))
        source.update(demoStep=6, samplingHz=10, rendered=16, stride=15)
        pictures = [files.read(row["file"]) for row in source["items"]]
    with ZipFile(device, "w") as output:
        for item, image in zip(source["items"], pictures):
            item["index"] *= 15
            item["file"] = item["file"].replace("000001", "000015")
            output.writestr(item["file"], image)
        output.writestr("review.json", json.dumps(source))
    grid = dict(scale=6, source=sha256(device.read_bytes()).hexdigest(), channel="game", spp=1)
    reference = dict(source, version=2, grid=grid, items=[], samplingHz=60, backend="compute",
                     rendered=91, images="rendered", generated=0, stride=1)
    with ZipFile(base, "w") as output:
        for tick, image in zip((0, 87, 90), pictures):
            name = f"frame_{tick:06d}.png"
            output.writestr(name, image)
            reference["items"].append(dict(index=tick, input="64x36", source="rendered", file=name, ms=None))
        output.writestr("review.json", json.dumps(reference))
    return [base, device]


def check(node, chrome, esbuild):
    """Verify the no-data and preloaded versions without a web server or game executable."""
    env = dict(os.environ, CHROME=chrome)
    examples = subprocess.check_output([node, "--input-type=module", "-e", SAMPLES], cwd=WEB, timeout=30)
    with tempfile.TemporaryDirectory(prefix="tenon-reports-") as root:
        folder = Path(root)
        paths = []
        for index, report in enumerate(json.loads(examples)):
            file = folder / f"报告 {index + 1}.json"
            file.write_text(json.dumps(report), encoding="utf-8")
            paths.append(file)
        base = [sys.executable, "-B", SCRIPT, "--esbuild", esbuild]
        captures = [archive(folder, True), archive(folder, False), "2"]
        captures += game_reference(folder, captures[0])
        for name in ("empty", "samples"):
            page = folder / (name + ".html")
            args = [] if name == "empty" else ["--benchmark", *paths[:2], "--device", *paths[2:]]
            subprocess.run([*base, *args, "-o", page], check=True, timeout=60)
            assert str(folder).encode() not in page.read_bytes()
            frames = captures if name == "samples" else []
            subprocess.run([node, WEB / "standalone_reports.mjs", page, folder / name, name, *frames],
                           check=True, timeout=125, env=env)
        invalid = [[paths[0]], [paths[2]] * 3]
        for index, files in enumerate(invalid):
            out = folder / f"bad{index}.html"
            result = subprocess.run([*base, "--device", *files, "-o", out], capture_output=True, timeout=30)
            assert result.returncode and b"ValueError" in result.stderr and not out.exists()


if __name__ == "__main__":
    check(*sys.argv[1:])
