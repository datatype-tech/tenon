"""A fresh final submission serves as the reference for every geometry edit."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def run(*args, env=None):
    subprocess.run(args, check=True, timeout=180, env=env)


def verify(app, folder):
    project = folder / "Ranges"
    run(app, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project / "game.bid")
    run(app, "build", project, "--target", "linux-live", "--release")
    program = project / "build/linux-live/game"

    def capture(tick, stride):
        base = folder / f"{tick}-{stride}"
        trace, picture = base.with_suffix(".json"), base.with_suffix(".png")
        run(program, "--headless", "--renderer", "software", "--width", "256", "--height", "144",
            "--view", "albedo", "--rays", "native", "--no-audio", "--ticks", str(tick),
            "--stride", str(stride), "--trace", trace, "--capture", picture)
        metrics = [e["args"] for e in json.loads(trace.read_bytes())["traceEvents"] if e["name"] == "trace"]
        assert len(metrics) == tick // stride
        assert metrics[0]["retainedTriangles"] == 0
        return picture.read_bytes(), metrics[-1]

    # Only the changed span should miss, unless the edit shifts subsequent
    # triangle offsets. Material color, lamp and lens changes are independent.
    seen = set()
    for i, expected in enumerate([25, 13, 25, 25, 13, 25, 24, 13, 0, 0, 0, 0, 237], start=2):
        fresh, original = capture(i, i)
        image, cached = capture(i, 1)
        assert original["triangles"] == cached["triangles"]
        assert cached["retainedTriangles"] == expected, (i, expected, cached)
        assert fresh == image, i
        seen.add(fresh)
    assert len(seen) >= 10
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        from PIL import Image, ImageChops, ImageStat
        run(app, "build", project, "--target", "web", "--release")
        reference = Image.open(folder / "8-8.png").convert("RGB")
        for mode in (["software", "gpu"] if os.getenv("TENON_TEST_RENDERER") == "gpu" else ["software"]):
            env = dict(os.environ, TENON_TEST_RENDERER=mode)
            run("node", Path(__file__).with_name("browser.mjs"), project / "build/web", "retained",
                folder, env=env)
            name = "webgpu" if mode == "gpu" else "wasm-rt"
            image = Image.open(folder / (name + ".png")).convert("RGB")
            assert image.size == reference.size
            assert max(ImageStat.Stat(ImageChops.difference(image, reference)).mean) < .5


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-ranges-") as temp:
        verify(Path(sys.argv[1]).resolve(), Path(temp))
