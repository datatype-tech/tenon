"""Drive the same local draft through the editor server and the standalone renderer."""
import base64
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

from common import EXE, ROOT
from ide_host import live

API = "/editor/api/native"


def verify_review(root, frame):
    """Cover the capture budget and reject incomplete or mismatched preview directories."""
    sys.path.insert(0, str(ROOT / "editor/ide"))
    from native_sequence import MAX_PIXELS, collect, plan
    for width in (320, 640, 960, 1280, 1600, 1920):
        size = (width, width * 9 // 16)
        for count in (3, 8, 14, 30, 60, 120):
            args = []
            step = plan(dict(action="render", review=True), count, size, root, args)
            assert args == ["--sequence", root / "frames", "--sequence-stride", str(step)]
            slots = len(range(0, count - 1, step)) + 1
            assert 2 <= slots <= 16 and slots * size[0] * size[1] <= MAX_PIXELS
    folder = root / "frames"
    folder.mkdir()
    first, last = folder / "frame_000000.png", folder / "frame_000002.png"
    first.write_bytes(frame)
    for broken in (None, frame[:-3], frame[:45] + bytes([frame[45] ^ 1]) + frame[46:], frame + b"?"):
        if broken is not None:
            last.write_bytes(broken)
        try:
            collect(root, 2, 3, (320, 180), frame)
        except ValueError:
            continue
        raise AssertionError("corrupt frame accepted")
    last.write_bytes(frame)
    assert len(collect(root, 2, 3, (320, 180), frame)["frames"]) == 2
    for size, final in (((640, 360), frame), ((320, 180), frame[:-1])):
        try:
            collect(root, 2, 3, size, final)
        except ValueError:
            continue
        raise AssertionError("mismatched capture accepted")


def check(root):
    project = root / "Garden"
    subprocess.run([EXE, "init", project], check=True, timeout=30)
    level = project / "assets/Garden.tnm"
    level.parent.mkdir(exist_ok=True)
    original = "level Garden { entity Lens { type=camera; pos=1,1,3; target=0,0,0; } }"
    level.write_text(original)
    draft = original[:-1] + " entity Sun { type=sphere; pos=0,0,0; } }"
    style = {"version": 1, "aa": "taa", "filmic": True, "filter": "mono", "strength": 100}
    opts = dict(action="render", path="assets/Garden.tnm", text=draft, width=320, frames=3,
                backend="cpu", graphics=json.dumps(style), token="render-case-012345678")
    with live("editor", project) as request:
        devices = request(API, {"action": "devices"})
        assert "CPU" in devices["log"]
        for d in devices["devices"]:
            assert d["nvidia"] == (int(d["vendor"], 16) == 0x10de and not d["software"])
        for values in (dict(quality="high"), dict(orbit="1"), dict(backend="unknown"), dict(action="probe"), dict(width=480),
                       dict(reviewGenerated=True), dict(review=True, reviewGenerated=True),
                       dict(review=True, reviewGenerated=1), dict(backend="dlss", window=True, review=True, reviewGenerated=True),
                       dict(frames=1, review=True), dict(review=1), dict(backend="dlss", action="probe", review=True),
                       dict(frames=True), dict(device=True), dict(window=True), dict(text=123),
                       dict(camera={"alien": 1}), dict(graphics="{}"), dict(graphics="z" * 8200)):
            assert request(API, {**opts, **values}, status=400)["error"]
        for values in (dict(referenceScale=True), dict(referenceScale="2"), dict(referenceScale=7),
                       dict(referenceScale=0), dict(referenceScale=3, frames=8), dict(referenceScale=2, review=False),
                       dict(referenceScale=2, width=1920), dict(referenceScale=3, backend="dlss"),
                       dict(referenceScale=2, window=True, backend="compute")):
            assert request(API, {**opts, "review": True, **values}, status=400)["error"]
        if not devices["ngx"]:
            info = request(API, dict(opts, backend="dlss", action="probe"))
            assert info["status"] == "unavailable" and "provider unavailable" in info["log"]
        result = request(API, opts)
        assert result["status"] == "complete" and result["inputs"] == ["320x180"] * 3
        assert result["backend"] == "cpu" and len(result["trace"]["traceEvents"]) >= 9
        for extra in (dict(series=None), dict(series=True), dict(series="old"), dict(series=1),
                      dict(series="new", action="probe", backend="dlss"), dict(series="new", review=True)):
            assert request(API, {**opts, **extra}, status=400)["error"]
        first = request(API, dict(opts, series="new"))
        assert first["status"] == "complete" and first["image"] == result["image"]
        key = first["snapshot"]["id"]
        assert len(key) == len(first["snapshot"]["draft"]) == 64
        again = request(API, dict(opts, series=key))
        assert again["snapshot"] == first["snapshot"] and first["image"] == again["image"]
        for change in (dict(text=draft+"\n"), dict(width=640), dict(frames=4), dict(orbit=True), dict(quality="photo")):
            assert request(API, dict(opts, series=key, **change)) == {"status": "changed"}
        marker = level.with_name("added.txt")
        marker.write_bytes(b"New asset")
        assert request(API, dict(opts, series=key)) == {"status": "changed"}
        marker.unlink()
        style_path, path = root / "image.json", root / "draft.tnm"
        style_path.write_text(opts["graphics"])
        path.write_text(draft)
        reference = root / "entry.png"
        subprocess.run([EXE, "render", "--quality", "live", "--scene", level, "--draft", path,
                        "--width", "320", "--height", "180", "--frames", "3", "--bounces", "1",
                        "--graphics", style_path, "--dlss", "off", "--backend", "cpu",
                        "--headless", "-o", reference], check=True, timeout=35)
        assert base64.b64decode(result["image"]) == reference.read_bytes()
        assert not result.get("review")
        motion = dict(opts, graphics=json.dumps(dict(style, aa="off")), review=True, orbit=True)
        take = request(API, motion)
        dense = request(API, dict(motion, referenceScale=3))
        assert dense["samplingHz"] == 90 and take["samplingHz"] == 30
        assert len(dense["inputs"]) == 7 and dense["review"]["stride"] == 1
        assert dense["review"]["frames"][1]["image"] != dense["review"]["frames"][2]["image"]
        for i, slot in enumerate(take["review"]["frames"]):
            image = dense["review"]["frames"][i*3]
            assert slot.get("image", take["image"]) == image.get("image", dense["image"])
        review = request(API, dict(opts, frames=30, review=True, orbit=True))
        samples = review["review"]["frames"]
        assert len(review["inputs"]) == 30 and review["review"]["stride"] == 2
        indices = [*range(0, 29, 2), 29]
        assert [s["index"] for s in samples] == indices and "image" not in samples[-1]
        snapshots = root / "all"
        subprocess.run([EXE, "render", "--quality", "live", "--scene", level, "--draft", path,
                        "--width", "320", "--height", "180", "--frames", "30", "--bounces", "1",
                        "--graphics", style_path, "--dlss", "off", "--backend", "cpu", "--orbit", "1.5",
                        "--sequence", snapshots, "--headless", "-o", reference], check=True, timeout=45)
        for slot in samples:
            png = snapshots / ("frame_%06d.png" % slot["index"])
            assert base64.b64decode(slot.get("image", review["image"])) == png.read_bytes()
        assert samples[0]["image"] != samples[1]["image"]
        verify_review(root, reference.read_bytes())
        changed = request(API, dict(opts, camera={"pos": [2, 1, 4]}))
        assert changed["image"] != result["image"]
        motion = request(API, dict(opts, quality="clean", orbit=True))
        assert motion["image"] != result["image"]
        still = request(API, dict(opts, quality="photo", frames=1))
        assert still["inputs"] == ["320x180"] and still["image"] != result["image"]
        if "--gpu" in sys.argv:
            for kind in ("compute", "vulkan"):
                run = request(API, dict(opts, backend=kind))
                assert run["status"] == "complete" and run["inputs"] == result["inputs"]
                assert run["backend"] == kind
                for angle in (True, False):
                    take = request(API, dict(opts, backend=kind, review=True, orbit=angle))
                    assert len(take["review"]["frames"]) == 3
                    again = request(API, dict(opts, backend=kind, review=True, orbit=angle))
                    assert take["review"] == again["review"] and take["image"] == again["image"]
        with ThreadPoolExecutor(max_workers=1) as pool:
            running = pool.submit(request, API, dict(opts, frames=120, width=1280))
            stop = dict(action="cancel", token=opts["token"])
            for _ in range(50):
                time.sleep(.03)
                if request(API, stop)["cancelled"]:
                    break
            assert running.result(timeout=8)["status"] == "cancelled"
            assert not request(API, stop)["cancelled"]
    assert level.read_text() == original and not (level.parent / "tenon.graphics.json").exists()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-graphics-") as work:
        check(Path(work))
