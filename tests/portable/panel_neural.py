"""Check in-game renderer changes and rollback on a private display using the guide recorder."""
import ctypes as c
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from PIL import ImageGrab
import keystrokes as keys
import panel_restore

assert os.environ.get("TENON_PRIVATE_XVFB") == "1"
x = keys.x
d = keys.d = x.XOpenDisplay(None)
assert d
left, right, down, enter, tab, escape, menu = 0xff51, 0xff53, 0xff54, 0xff0d, 0xff09, 0xff1b, 0xffbe
output = Path("session.log")
size = ("1280", "720") if os.getenv("TENON_TEST_PANEL_LARGE") else ("320", "180")
args = [*sys.argv[1:], "--save-dir", "saves", "--no-audio", "--fullscreen", "--debug", "--width", size[0], "--height", size[1],
        "--dlss", "balanced", "--present", os.getenv("TENON_TEST_PRESENT", "vulkan"), "--trace", "switch.json",
        "--lang", os.getenv("TENON_TEST_LANGUAGE", "en")]


def text():
    return output.read_text(errors="replace")


def title():
    w = keys.find(b"Vulkan RT")
    name = c.c_char_p()
    if w and x.XFetchName(d, w, c.byref(name)) and name.value:
        value = name.value.decode("utf-8", "replace")
        x.XFree(name)
        return value
    return ""


def until(check, what, timeout=50):
    end = time.monotonic() + timeout
    while time.monotonic() < end and player.poll() is None:
        if check():
            return
        time.sleep(.09)
    raise AssertionError((what, title(), player.poll(), text()[-1200:]))


def tap(*codes):
    for code in codes:
        keys.tap(code)
        time.sleep(.16)


def record(name):
    dest = os.environ.get("TENON_PANEL_CAPTURE")
    if dest:
        ImageGrab.grab(xdisplay=os.environ["DISPLAY"]).save(Path(dest) / (name + ".png"))


def visible():
    """Sample the interior of the graphic panel's gold Apply button."""
    image = ImageGrab.grab(xdisplay=os.environ["DISPLAY"])
    # Some X servers respect the requested window size even in fullscreen mode.
    return image.convert("RGB").tobytes().count(bytes((243, 200, 130)) * 3) > 90


def options():
    tap(menu)
    until(visible, "F1")
    time.sleep(.12)
    tap(tab)


def committed(message, aa):
    until(lambda: message in text(), message)
    until(lambda: aa in title() and not visible(), "current graphics " + aa)
    print(title(), flush=True)


def exercise():
    until(lambda: " dlss " in title(), "first reconstruction", 85)
    x.XSetInputFocus(d, keys.find(b"Vulkan RT"), 2, 0)
    print(title(), flush=True)
    options()
    tap(right, right, enter)
    until(lambda: "restored previous graphics device" in text(), "rollback")
    until(visible, "rejected profile leaves the menu active")
    assert not Path("saves/tenon-dlss.v1").exists()
    record("rolled-back")
    tap(left, down, right, down, right, down, right, down, right, right)
    record("reconstruction")
    tap(enter)
    committed("Applied DLSS=1 RR=1 target=30 generation=2", " dlss+rr ")
    until(lambda: "generated=1" in text().split("Applied DLSS=1")[-1],
          "frames after rollback")
    options()
    # 2x -> automatic -> off -> 3x. A fixed six-mode menu would select an unsupported rate.
    tap(down, down, down, right, down, left, left, left)
    record("limit")
    tap(enter)
    committed("Applied DLSS=1 RR=1 target=40 generation=3", " dlss+rr ")
    until(lambda: "generated=2" in text().split("path=rate")[-1], "cadence without a new device")
    options()
    record("active")
    tap(right, enter)
    committed("Applied DLSS=2 RR=1 target=40 generation=3", " dlss+rr ")
    until(lambda: "live frame=" in text().split("path=feature")[-1], "new feature on the same device")
    options()
    tap(left, escape)
    until(lambda: not visible(), "cancel")
    assert "Applied DLSS=0" not in text()
    options()
    tap(left, left, enter)
    committed("Applied DLSS=0", " fxaa ")
    options()
    tap(left, enter)
    committed("Applied DLSS=5", " dlaa ")
    until(lambda: "live frame=" in text().split("Applied DLSS=5")[-1], "new history")
    tap(escape)
    assert player.wait(timeout=25) == 0


with output.open("wb") as log:
    env = dict(os.environ, TENON_TEST_PANEL="1", TENON_TEST_GUIDES="1", TENON_NGX_TRACE="1",
               TENON_TEST_FG_CAP3="1")
    with subprocess.Popen(args, env=env, stdout=log, stderr=subprocess.STDOUT) as player:
        try:
            exercise()
        except BaseException:
            record("failure")
            raise
        finally:
            if player.poll() is None:
                player.kill()

events = json.loads(Path("switch.json").read_bytes())["traceEvents"]
rows = [e["args"] for e in events if e["name"] == "trace"]
assert {"dlss", "dlss+rr", "fxaa", "dlaa"} <= {row["aa"] for row in rows}
assert not any(row.get("dlss") == "ultra-performance" for row in rows)
rr = [row for row in rows if row.get("rayReconstruction")]
assert rr and all(row["dlssModel"] == "D" for row in rr)
assert {row["dlssTarget"] for row in rr} == {30, 40}
assert {row["dlss"] for row in rr} == {"quality", "balanced"}
assert {1, 2} <= {row.get("generated") for row in rr}
assert {row["frameLimit"] for row in rr} == {3}
assert all(row["frameMultiplier"] <= 3 for row in rr)
assert text().count("path=rate") == text().count("path=feature") == 1
assert text().count("path=device") == 3
for key in ("dlss", "dlss+rr", "dlaa"):
    assert next(row for row in rows if row["aa"] == key)["dlssReset"]
assert "VUID-" not in text() and "SYNC-HAZARD" not in text()
panel_restore.exercise(sys.argv[1:])
print("DLSS menu rollback, SR, RR, rates, 2x/3x generation, off and DLAA verified with recorder")
