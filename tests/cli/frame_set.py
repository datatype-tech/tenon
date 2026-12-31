"""Check exact absolute time and PNG identity across skipped regions in a single render process."""
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from common import EXE

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"editor/qualification"))
from frame_contract import describe, interval
import frame_reference
import review_input


def run(root, *options, success=True):
    args = [EXE, "render", "--headless", "--backend", "cpu", "--scene", "gallery", "--frames", "27", "--fps", "60",
            "--width", "144", "--height", "81", "--spp", "1", "--orbit", "4.5", "--bounces", "1", *options]
    proc = subprocess.run(args, cwd=root, text=True, capture_output=True, timeout=90)
    assert proc.returncode == (0 if success else 2), (options, proc.returncode, proc.stdout, proc.stderr)
    return proc.stdout


def prove(root):
    """An actual sparse reference ZIP must match all seven retained images in the complete sweep."""
    channel = "dlss-dynamic-fg"
    details = dict(input="1280x720", stride=interval(channel), inputs=["1280x720"]*6+["960x540"]*8,
                   targetFps=1000, minimum="640x360")
    review = describe(channel, details)
    review.update(width=144, height=81)
    grid = frame_reference.plan(channel, review, "a"*64, "cpu", 1)
    digest = frame_reference.render(EXE, grid, None, root)
    assert digest == sha256((root/"reference.zip").read_bytes()).hexdigest()
    parsed, _, _ = review_input.read(root/"reference.zip")
    assert parsed == grid and len(parsed["items"]) == 7
    run(root, "--sequence", "all", "-o", "last.png")
    assert len(list((root/"all").iterdir())) == 27
    for item in parsed["items"]:
        file = item["file"]
        assert (root/"all"/file).read_bytes() == (root/"frames"/file).read_bytes()
    assert (root/"last.png").read_bytes() == (root/"final.png").read_bytes()
    baseline = ["--sampling", "progressive", "--seed", "101"]
    run(root, *baseline, "--sequence", "progressive")
    log = run(root, *baseline, "--sequence", "middle", "--frame-set", "3,11,26")
    assert "3 frame(s)" in log and len(list((root/"middle").iterdir())) == 3
    for item in (root/"middle").iterdir():
        assert item.read_bytes() == (root/"progressive"/item.name).read_bytes()


def reject(root):
    for text in ("0,1", "0,-1,26", "3,2,26", "0,0,26", "0,,26", ",26", "26,", "26.0", "1 2,26",
                 "0000000,26", "0,1000000", ",".join(map(str, range(4097)))):
        run(root, "--sequence", "bad", "--frame-set", text, success=False)
    for flags in (["--frame-set", "26"], ["--history", "1"], ["--upscaler", "temporal"], ["--shutter", "90"],
                  ["--from-frame", "1"], ["--sequence-stride", "2"], ["--save-film", "bad.exr"], ["--aov-dir", "a"]):
        run(root, "--sequence", "bad", "--frame-set", "0,26", *flags, success=False)
    run(root, "--frame-set", "26", success=False)
    assert not list(root.iterdir())


with TemporaryDirectory(prefix="Tenon sparse ") as folder:
    reject(Path(folder))
    prove(Path(folder))
