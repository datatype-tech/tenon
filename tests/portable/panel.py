"""Interact with a full-screen desktop graphics panel in an isolated X server."""
import ctypes as c
import os
import json
from pathlib import Path
import subprocess
import sys
import time
import tempfile
from PIL import Image, ImageGrab
import keystrokes as keys

assert os.environ.get("TENON_PRIVATE_XVFB") == "1"
x, xt = keys.x, keys.xt
d = keys.d = x.XOpenDisplay(None)
assert d
xt.XTestFakeMotionEvent.argtypes = [keys.handle, c.c_int, c.c_int, c.c_int, keys.number]
xt.XTestFakeButtonEvent.argtypes = [keys.handle, c.c_uint, c.c_int, keys.number]
WIN = sys.argv[-1].lower().endswith(".exe")


def title():
    w = keys.find(b"CPU RT")
    name = c.c_char_p()
    if w and x.XFetchName(d, w, c.byref(name)) and name.value:
        text = name.value.decode()
        x.XFree(name)
        return text
    return ""


def until(check, target):
    end = time.monotonic() + 25
    while time.monotonic() < end and proc.poll() is None:
        if check():
            return
        time.sleep(.055)
    raise AssertionError((target, title(), proc.poll()))


def visible():
    # Interior of the Apply button. Far from text or anti-aliased corners.
    frame = ImageGrab.grab(bbox=(1007, 617, 1023, 631), xdisplay=os.environ["DISPLAY"])
    return frame.getcolors(1) == [(16 * 14, (243, 200, 130))]


def indicator(hold=False):
    frame = ImageGrab.grab(bbox=(42, 122, 46, 126), xdisplay=os.environ["DISPLAY"])
    return frame.getcolors(1) == [(16, (243, 200, 130) if hold else (116, 218, 195))]


def record(name):
    output = os.environ.get("TENON_PANEL_CAPTURE")
    if output:
        ImageGrab.grab(xdisplay=os.environ["DISPLAY"]).save(Path(output) / (name + ".png"))


def aim(xpos, ypos):
    xt.XTestFakeMotionEvent(d, 0, xpos, ypos, 0)
    x.XFlush(d)
    target = xpos + (4 if xpos < 640 else -4)
    def marker():
        pixel = ImageGrab.grab(bbox=(target, ypos, target+1, ypos+1), xdisplay=os.environ["DISPLAY"])
        return pixel.getpixel((0, 0)) == (243, 200, 130)
    until(marker, "frozen pixel probe")


def click(xpos, ypos):
    xt.XTestFakeMotionEvent(d, 0, xpos, ypos, 0)
    for down in (1, 0):
        xt.XTestFakeButtonEvent(d, 1, down, 0)
    x.XFlush(d)
    time.sleep(.18)


def tap(code):
    keys.tap(code)
    time.sleep(.18)


folder = tempfile.TemporaryDirectory(prefix="tenon-prefs-")
saved = Path(folder.name) / "tenon-graphics.v1"
report = Path(folder.name) / "panel.json"
capture = Path(folder.name) / "panel.png"
args = ["--save-dir", folder.name, "--capture", capture, "--trace", report,
        "--probe", "640,320", "--renderer", "software", "--fullscreen", "--debug", "--width", "1280",
        "--height", "720", "--rays", "160", "--no-audio", "--aa", "taa", "--fx", "2",
        "--anisotropy", "4", "--lang", "en" if WIN else "zh"]
with subprocess.Popen([*sys.argv[1:], *args]) as proc:
    try:
        until(lambda: "taa  off  beauty AF4x FX2" in title(), "startup")
        until(indicator, "F3 graph")
        x.XSetInputFocus(d, keys.find(b"CPU RT"), 2, 0)
        print(title(), flush=True)
        tap(0xffbe)  # F1
        until(visible, "open")
        record("win-settings" if WIN else "settings")
        paused = title()
        tap(0xff53)  # right, 160 -> 240
        tap(0xff54)  # down
        tap(0xff53)  # TAA -> SSAA 2x
        assert paused == title()
        tap(0xff1b)  # Escape cancels, not quit
        until(lambda: not visible(), "cancel")
        until(lambda: paused != title() and "160 rays" in title() and "taa  off" in title(), "restore")
        assert not saved.exists()
        tap(0xffbe)
        until(visible, "reopen")
        tap(0xff51)  # left, 160 -> 96
        tap(0xff54)
        tap(ord("w"))  # up to ray width
        tap(ord("s"))  # down to AA
        tap(0xff51)  # TAA -> FXAA
        click(1200, 302)  # AF 4 -> 8
        click(1200, 421)  # filter -> convex
        record("win-picked" if WIN else "picked")
        click(1100, 628)
        until(lambda: not visible(), "apply")
        until(lambda: "96 rays" in title() and "fxaa  convex  beauty AF8x FX2" in title(), "settings")
        print(title(), flush=True)
        tap(0xffc3)  # F6
        until(lambda: indicator(True), "F6 hold")
        paused_frame = keys.paused_count(keys.find(b"CPU RT"))
        aim(1279, 719)
        aim(0, 0)
        aim(615, 280)
        assert paused_frame == keys.paused_count(keys.find(b"CPU RT"))
        record("win-hold" if WIN else "hold")
        tap(0xffc4)  # F7
        until(lambda: keys.paused_count(keys.find(b"CPU RT")) == paused_frame + 1, "single step")
        tap(0xffc0)  # F3 hides the graph on the frozen frame
        until(lambda: not indicator(True), "hide")
        clear = ImageGrab.grab(xdisplay=os.environ["DISPLAY"])
        tap(0xffc0)
        until(lambda: indicator(True), "show")
        aim(1000, 400)
        tap(0xff1b)
        assert proc.wait(timeout=20) == 0
    finally:
        if proc.poll() is None:
            proc.kill()


with Image.open(capture) as png:
    assert clear.tobytes() == png.convert("RGB").tobytes(), "debug HUD leaked into the capture"
events = json.loads(Path(report).read_bytes())["traceEvents"]
trace = [event["args"] for event in events if event["name"] == "trace"]
assert len(trace) == paused_frame + 1
assert trace[0]["aa"] == "taa" and trace[0]["anisotropy"] == 4 and trace[0]["rays"] == 160
assert trace[-1]["filter"] == "convex" and trace[-1]["anisotropy"] == 8 and trace[-1]["rays"] == 96
assert trace[-1]["stepBudget"] == 1 and trace[-1]["backend"] == "cpu"
assert saved.read_bytes() == b"96 1 8 2 1 75\n"


def launch(expected):
    global proc
    base = ["--save-dir", folder.name, "--renderer", "software", "--width", "320",
            "--no-audio", "--debug", "--aa", "off"]
    with subprocess.Popen([*sys.argv[1:], *base]) as proc:
        try:
            until(lambda: expected in title(), expected)
            print(title(), flush=True)
            x.XSetInputFocus(d, keys.find(b"CPU RT"), 2, 0)
            tap(0xff1b)
            assert proc.wait(timeout=20) == 0
        finally:
            if proc.poll() is None:
                proc.kill()


launch("off  convex  beauty AF8x FX2")  # explicit AA overrides profile
saved.write_bytes(b"96 4 8 1 5 101\n")  # discard entire profile when the last value is invalid
launch("off  off  beauty AF4x FX2")
folder.cleanup()
