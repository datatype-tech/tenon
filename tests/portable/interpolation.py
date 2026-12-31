"""Check generated presentations without using model inference for assertions."""
import json
from pathlib import Path
import shutil
import sys
from struct import unpack_from

from guide_data import Guide
import live_archive


def composition(file, cut):
    data = file.read_bytes()
    w, h, count, reset = unpack_from("<4I", data)
    assert (w, h, count, reset) == (193, 121, 5, cut)
    n = w * h
    assert len(data) == 16 + n * 9
    back, scene, mask = data[16:16 + n * 4], data[16 + n * 4:16 + n * 8], data[16 + n * 8:]
    assert mask[0] == 0 and back[:4] == scene[:4]
    assert set(mask) == {0, 64, 128, 160, 255}
    assert mask[4 * w + 4] == 255 and mask[4 * w + 15] == 128
    assert mask[8 * w + 21] == 160 and mask[8 * w + 25] == 64
    k = 4 * (4 * w + 4)
    assert back[k:k + 4] == bytes((255, 0, 0, 255)) and scene[k:k + 4] != back[k:k + 4]
    assert all(pixel == 255 for pixel in back[3::4] + scene[3::4])
    assert all(value or back[i * 4:i * 4 + 4] == scene[i * 4:i * 4 + 4]
               for i, value in enumerate(mask))
    return n - mask.count(0)


def slide(guide):
    """The central surface translates by 10 cm every tick with a stationary camera."""
    index = guide.w * (guide.h // 2) + guide.w // 2
    x, y = guide.velocity[index]
    if guide.cut:
        assert x == y == 0
        return
    perspective = guide.clip[11] != 0
    inverse = (guide.depth[index] - guide.clip[10]) / guide.clip[14] if perspective else 1.
    expected = -.05 * guide.w * guide.clip[0] * inverse
    assert abs(x - expected) < .01 and abs(y) < .01, (x, y, expected)


def results(dest):
    trace = json.loads((dest / "log.json").read_text())["traceEvents"]
    return [event["args"] for event in trace if event["name"] == "trace"]


def check(root):
    """A cut resets history and primes the feature without displaying a marker."""
    fixed = root / "6x"
    rows = results(fixed)
    assert len(rows) == 5 and [r["generated"] for r in rows] == [0, 5, 5, 0, 5], rows
    assert rows[-1]["totalGenerated"] == 15
    for i, item in enumerate(rows):
        assert item["frameMultiplier"] == item["frameLimit"] == 6
        assert item["dlssFrame"] == i + 1 and item["dlssReset"] == (i in (0, 3))
        covered = composition(fixed / f"presentation-{i:03d}.bin", i in (0, 3))
        assert item["hudAlpha"] is True and item["hudPixels"] == covered > 0
        slide(Guide(fixed / f"guide-{i:03d}.bin"))
    reference = (root / "off/final.png").read_bytes()
    for case in ["auto", "6x"]:
        assert (root / case / "final.png").read_bytes() == reference
    for row in results(root / "auto"):
        assert row["frameTarget"] == 144 and 1 <= row["frameMultiplier"] <= 6
        assert row["generated"] <= row["frameMultiplier"] - 1
    assert not list((root / "off").glob("presentation-*.bin"))


def pause(dest, run, cmd, mode, **env):
    """The game suspends interpolation on frames six and seven. SR and RR keep running."""
    dest.mkdir()
    longer = list(cmd)
    longer[longer.index("--ticks") + 1] = "9"
    target = ("--frame-target", "144") if mode == "auto" else ()
    run(dest, *longer, "--frame-generation", mode, *target, "--trace", "log.json", **env)
    rows = results(dest)
    assert len(rows) == 9
    assert [r["dlssFrame"] for r in rows] == list(range(1, 10))
    assert [i for i, r in enumerate(rows) if r["dlssReset"]] == [0, 3]
    assert [r["generated"] for r in rows[5:8]] == [0, 0, 0]
    assert [r["frameMultiplier"] for r in rows[5:7]] == [1, 1]
    assert rows[7]["frameMultiplier"] >= 2
    if mode == "6x":
        assert [r["generated"] for r in rows] == [0, 5, 5, 0, 5, 0, 0, 0, 5]
        assert rows[-1]["totalGenerated"] == 20
        files = sorted(dest.glob("presentation-*.bin"))
        assert len(files) == 7
        for i, path in enumerate(files):
            composition(path, i in (0, 3, 5))


def exercise(root, run, cli, env):
    project = root / "Island"
    (project / "game.bid").write_bytes(Path(__file__).with_name("generation.bid").read_bytes())
    run(root, cli, "build", project, "--target", "linux-live", "--release", **env)
    game = project / "build/linux-live/game"
    basic = (game, "--width", "193", "--height", "121", "--no-audio", "--demo",
             "--ticks", "5", "--stride", "1", "--dlss", "quality", "--dlss-rr", "on")
    run(root, *basic, "--headless", "--frame-generation", "6x", "--dlss-info")
    run(root, *basic, "--headless", "--frame-generation", "6x", expect=2)
    run(root, *basic, "--frame-target", "30", expect=2)
    run(root, *basic, "--frame-generation", "7x", expect=2)
    run(root, *basic, "--headless", "--present", "vulkan", expect=2)
    run(root, *basic, "--present", "surface", "--reflex", "on", expect=2)
    if not shutil.which("xvfb-run"):
        return
    cmd = ("xvfb-run", "-a", "-s", "-noreset -screen 0 1024x768x24", *basic)
    for mode in ("6x", "off", "auto"):
        dest = root / mode
        dest.mkdir()
        args = ("--frame-target", "144") if mode == "auto" else ()
        archive = ("--frames-zip", "shots.zip") if mode == "6x" else ()
        output = run(dest, *cmd, "--frame-generation", mode, *args, *archive, "--trace", "log.json",
                     "--capture", "final.png")
        assert "Freight | 5 ticks" in output, output
        if archive:
            live_archive.slots(dest, output, 5)
    check(root)
    for mode in ("6x", "auto"):
        pause(root / ("pause-" + mode), run, cmd, mode)
    fixed_log = results(root / "6x")
    assert all(item["presentation"] == "vulkan" for item in fixed_log)
    surface = root / "surface"
    surface.mkdir()
    text = run(surface, *cmd, "--present", "surface", "--frame-generation", "3x", "--capture", "copy.png",
               "--frames-zip", "shots.zip")
    live_archive.slots(surface, text, 2, "copy.png")
    assert (surface / "copy.png").read_bytes() == (root / "off/final.png").read_bytes()
    window = root / "resize"
    window.mkdir()
    run(window, *cmd[:4], sys.executable, "-B", Path(__file__).with_name("chain_window.py"), game,
        TENON_PRIVATE_XVFB="1")
    dest = root / "failed"
    dest.mkdir()
    output = run(dest, *cmd, "--frame-generation", "3x", expect=1, TENON_TEST_FAIL_FRAME="1")
    assert "frame generation failed" in output
