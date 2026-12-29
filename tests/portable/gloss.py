"""A bright off-axis card must widen in rough metal, not in a mirror."""
import os
from pathlib import Path
import shutil
import sys
import tempfile
from PIL import Image, ImageChops, ImageStat

from contact import capture, fixture, run


def profile(image):
    assert image.size == (320, 180)
    result = []
    for level in range(4):
        # Stay inside the flat part of the band and average 31 rows.
        y = level * 45 + 7
        stats = [ImageStat.Stat(image.crop((x, y, x+1, y+31))) for x in range(320)]
        values = [s.mean[0] for s in stats]
        lit = sum(values[24:58])/34
        dark = sum(values[262:296])/34
        assert lit - dark > 100, (level, lit, dark)
        width = sum(.1 < (v-dark)/(lit-dark) < .9 for v in values)
        noise = sum(s.stddev[0] for s in stats[138:182])/44
        result.append((width, round(noise, 2)))
    return result


def check(cli, root):
    project = root / "Gloss"
    here = Path(__file__).resolve().parent
    run(cli, "init", project)
    shutil.copy(here / "gloss.bid", project / "game.bid")
    (project / "assets").mkdir()
    fixture(project / "assets/dome.hdr", lambda x, y: (0, 0, 0, 0))
    run(cli, "build", project, "--target", "linux-live", "--release")
    exe = project / "build/linux-live/game"
    modes = ["software", "gpu"] if os.environ.get("TENON_TEST_RENDERER") == "gpu" else ["software"]
    samples = {}

    def verify(image, backend, aa):
        records = profile(image)
        print(backend, aa, records, flush=True)
        widths = [w for w, _ in records]
        if aa == "off":
            assert max(widths) <= 1
        else:
            a, b, c, d = widths
            assert a <= 1 and 5 < b < 24 < c < 65 < d < 135
            assert max(n for _, n in records) < 7
        ref = samples.setdefault(aa, image)
        assert max(ImageStat.Stat(ImageChops.difference(image, ref)).mean) < 1

    for backend in modes:
        for aa in ["off", "ssaa2", "ssaa4", "taa"]:
            verify(capture(exe, backend, root / "metal.png", aa), backend, aa)
    if shutil.which("node") and shutil.which(os.environ.get("CHROME", "google-chrome")):
        run(cli, "build", project, "--target", "web", "--release")
        for backend in modes:
            env = dict(os.environ, TENON_TEST_RENDERER=backend, TENON_TEST_FX="2")
            run("node", here / "browser.mjs", project / "build/web", "gloss", root, env=env)
            name = "webgpu" if backend == "gpu" else "wasm-rt"
            with Image.open(root / (name + ".png")) as image:
                verify(image.convert("RGB"), name, "taa")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-gloss-") as folder:
        check(Path(sys.argv[1]).resolve(), Path(folder))
