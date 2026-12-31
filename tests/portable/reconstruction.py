"""Exercise a packaged Live client through a Vulkan recorder, without emulating DLSS."""
import json
from math import dist
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from guide_data import Guide
import interpolation
import guide_windows
import shared_module

CLI, MODULE = (Path(s).resolve() for s in sys.argv[1:3])
LIB = "libtenon_ngx.so"
KEY = "TENON_LIVE_NGX_LINUX"
COMMON = ("--headless", "--no-audio", "--no-hud", "--demo", "--ticks", "2", "--stride", "1",
          "--width", "205", "--height", "117")


def run(root, *args, expect=0, **overrides):
    env = {**os.environ, KEY: "", "TENON_LIVE_NGX_WINDOWS": "", "TENON_DLSS_UI_ALPHA": "1", "TENON_LIVE_NGX_NOTICE": "", "TENON_TEST_GUIDES": "1",
           "TENON_NGX_TRACE": "1", "TENON_NGX_MODULE_PATH": "", **overrides}
    process = subprocess.run(args, cwd=root, capture_output=True, text=True, timeout=320, env=env)
    text = process.stdout + process.stderr
    assert process.returncode == expect and "VUID-" not in text and "SYNC-HAZARD" not in text, (
        args, process.returncode, text[-1800:])
    return text


def package(root):
    run(root, CLI, "init", "Island", "--template", "beacon")
    profile = {"version": 1, "aa": "fxaa", "dlss": "prefer", "dlss_mode": "balanced"}
    (root / "Island/assets/tenon.graphics.json").write_text(json.dumps(profile))
    command = (CLI, "package", "Island", "--target", "linux-live", "-o")
    run(root, *command, "With", **{KEY: str(MODULE)})
    assert (root / "With" / LIB).read_bytes() == MODULE.read_bytes()
    assert not (root / "With/.tenon-ngx.sha256").exists()
    run(root, *command, "Plain")
    assert not (root / "Plain" / LIB).exists()
    assert not (root / "Island/build/linux-live" / LIB).exists()


def fallback(root):
    game = root / "Plain/game"
    assert "using the project AA setting" in run(root, game, *COMMON, "--capture", "default.png")
    run(root, game, *COMMON, "--dlss", "off", "--renderer", "software", "--capture", "off.png")
    assert (root / "off.png").read_bytes() == (root / "default.png").read_bytes()
    for args in (("--dlss-info",), ("--dlss", "quality"), ("--dlss", "on", "--dlss-rr", "on")):
        run(root, game, *COMMON, "--trace", "probe.json", *args, expect=77)
    for args in (("--dlss", "dlaa", "--dlss-target", "60"), ("--dlss", "on", "--aa", "taa"),
                 ("--dlss", "on", "--renderer", "software"), ("--dlss", "off", "--dlss-info"),
                 ("--dlss-rr", "on", "--dlss-model", "M"), ("--dlss", "on", "--rr-model", "D")):
        run(root, game, *COMMON, *args, expect=2)
    run(root, root / "With/game", *COMMON, "--dlss-info", "--trace", "probe.json")
    assert not list(root.glob("*probe.json*")) and not list(root.glob("guide-*.bin"))


def check(root, mode, frames, *options, model, rr=False, target=0):
    dest = root / mode
    dest.mkdir()
    result = run(dest, root / "With/game", *COMMON[:5], str(frames), *COMMON[6:],
                 "--fx", "1", "--trace", "trace.json", "--capture", "result.png", *options)
    assert "TEST ONLY" in result
    trace = json.loads((dest / "trace.json").read_text())["traceEvents"]
    args = [event["args"] for event in trace if event["name"] == "trace"]
    paths = sorted(dest.glob("guide-*.bin"))
    assert len(paths) == len(args) == frames
    old, worst = None, 0
    for i, path in enumerate(paths):
        row, guide = args[i], Guide(path)
        assert row["dlss"] == mode and row["dlssModel"] == model and row["dlssTarget"] == target
        assert row.get("dlssMinimum") == ("69x39" if target else None)
        assert row["rayReconstruction"] == rr == bool(guide.flags & 1)
        assert row["dlssFrame"] == i + 1 and row["dlssResets"] == 1 and row["dlssReset"] == guide.cut
        assert (row["rays"], row["rows"]) == (guide.w, guide.h)
        assert (row["filmWidth"], row["filmHeight"]) == (205, 117)
        assert dist(row["jitter"], (guide.jx, guide.jy)) < 1e-6
        assert abs(guide.ms - 1000 / 60) < .001 and abs(row["dlssMs"] - guide.ms) < .001
        if mode == "dlaa":
            assert (guide.w, guide.h) == (205, 117)
        else:
            assert 69 <= guide.w <= 102 and 39 <= guide.h <= 58
        if target and old:
            assert guide.w <= old.w
        worst = max(worst, guide.validate_beacon(old))
        old = guide
    print(mode, "frames", frames, "input widths", sorted({e["rays"] for e in args}),
          "maximum motion error in pixels", worst, flush=True)
    assert worst < .01


def particles(root):
    """Keep the same host cache and recompile a small, predictable particle scene."""
    run(root, CLI, "init", "Puffs")
    project = root / "Island"
    (project / "main.bid").write_bytes((root / "Puffs/main.bid").read_bytes())
    (project / "game.bid").write_bytes(Path(__file__).with_name("particles.bid").read_bytes())
    run(root, CLI, "build", project, "--target", "linux-live", "--release", **{KEY: str(MODULE)})
    dest = root / "effects"
    dest.mkdir()
    run(dest, project / "build/linux-live/game", "--headless", "--ticks", "5", "--stride", "1",
        "--width", "192", "--height", "120", "--no-audio", "--dlss", "dlaa", "--dlss-rr", "on")
    views = [Guide(path) for path in sorted(dest.glob("guide-*.bin"))]
    assert [v.cut for v in views] == [1, 1, 0, 0, 0]
    assert [v.clip[15] for v in views] == [1, 0, 0, 0, 0]
    sample = [(54, 60), (138, 60), (96, 60), (114, 94), (96, 87)]
    for view in views[:2]:
        assert [view.bias[y * 192 + x] for x, y in sample] == [1, 1, 0, 1, 0]
    assert min(views[2].bias) == 1
    assert [views[3].bias[y * 192 + x] for x, y in sample] == [1, 0, 0, 0, 0]
    assert not any(views[4].bias)


def reconfigure(dest, *game, **environment):
    """Change profiles inside one running game before the presentation tests."""
    if not shutil.which("xvfb-run"):
        return
    dest.mkdir()
    run(dest, "xvfb-run", "-a", "-s", "-noreset -screen 0 960x540x24",
        sys.executable, "-B", Path(__file__).with_name("panel_neural.py"), *game,
        TENON_PRIVATE_XVFB="1", TENON_TEST_PANEL="1", **environment)


def verify(root):
    fallback(root)
    shared_module.exercise(root, run)
    check(root, "balanced", 9, "--dlss-rr", "on", "--rr-model", "F", model="F", rr=True)
    check(root, "quality", 14, "--dlss", "quality", "--dlss-target", "1000",
          "--dlss-model", "M", model="M", target=1000)
    check(root, "dlaa", 3, "--dlss", "dlaa", model="default")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        package(work)
        verify(work)
        reconfigure(work / "switch", work / "With/game")
        particles(work)
        interpolation.exercise(work, run, CLI, {KEY: str(MODULE)})
        if len(sys.argv) > 3 and os.getenv("TENON_TEST_RENDERER") == "gpu":
            guide_windows.exercise(work, run, CLI, Path(sys.argv[3]).resolve(), reconfigure)
