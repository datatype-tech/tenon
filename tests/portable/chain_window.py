"""Resize an actual Vulkan window repeatedly and switch to an AOV mid-session."""
import ctypes as c
import json
import os
from pathlib import Path
import subprocess
import sys
import time

from PIL import Image
import keystrokes as keys
import display_trace

assert os.environ.get("TENON_PRIVATE_XVFB") == "1"
x = keys.x
x.XResizeWindow.argtypes = [keys.handle, keys.number, c.c_uint, c.c_uint]
keys.d = d = x.XOpenDisplay(None)
assert d


def until(process, check):
    deadline = time.monotonic() + 75
    while time.monotonic() < deadline and process.poll() is None:
        if result := check():
            return result
        time.sleep(.05)
    raise AssertionError((process.poll(), log.read_text(errors="replace")[-1440:]))


log = Path("window.log")
with log.open("wb") as out:
    args = [sys.argv[1], "--debug", "--no-audio", "--demo", "--dlss", "quality",
            "--frame-generation", "2x", "--present", "vulkan", "--reflex", "off",
            "--width", "193", "--height", "121", "--trace", "resize.json", "--capture", "last.png"]
    proc = subprocess.Popen(args, stdout=out, stderr=out)
    try:
        window = until(proc, lambda: keys.find(b"Vulkan RT"))
        x.XSetInputFocus(d, window, 2, 0)

        def pictures():
            return log.read_bytes().count(b"presented real")

        for size in [(352, 225), (361, 200), (195, 283), (400, 250)]:
            before = pictures()
            assert x.XResizeWindow(d, window, *size)
            x.XFlush(d)
            until(proc, lambda: pictures() >= before + 2)
        keys.tap(0xffc6)
        until(proc, lambda: keys.find(b"albedo"))
        before = pictures()
        until(proc, lambda: pictures() >= before + 2)
        keys.tap(0xff1b)
        assert proc.wait(timeout=30) == 0
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()

text = log.read_text(errors="replace")
assert "presented intermediate" in text
assert "VUID-" not in text and "SYNC-HAZARD" not in text, text[-1600:]
with Image.open("last.png") as image:
    assert image.size == (193, 121) and image.convert("RGB").getbbox()
doc = json.loads(Path("resize.json").read_text())
events = doc["traceEvents"]
slots = display_trace.timeline(doc)
assert len({p["swap"] for p in slots}) >= 4, slots
for kind, label in [("real", "real"), ("generated", "intermediate")]:
    submitted = [p for p in slots if p["kind"] == kind and p["result"] in {"ok", "suboptimal"}]
    assert len(submitted) == text.count("presented " + label)
rows = [event["args"] for event in events if event["name"] == "trace"]
assert all(row["presentation"] == "vulkan" and row["reflex"] == "off" for row in rows)
assert rows[0]["view"] == "beauty" and rows[-1]["view"] == "albedo"
assert "dlssFrame" not in rows[-1] and rows[-1]["aa"] == "off"
print(len(rows), "real frames across four swapchain resizes and AOV inspection")
