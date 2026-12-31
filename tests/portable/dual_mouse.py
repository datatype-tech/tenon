"""Drive an isolated X11 game window. Inspect the quantized tape, not the adapter."""
import ctypes as c
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

import keystrokes as k


def window(display, proc, title):
    for _ in range(480):
        w = k.find(title)
        if w:
            k.x.XSetInputFocus(display, w, 2, 0)
            attr = k.Attributes()
            assert k.x.XGetWindowAttributes(display, w, c.byref(attr))
            x, y, width, height = attr.geometry[:4]
            assert k.xt.XTestFakeMotionEvent(display, -1, x + width//2, y + height//2, 0)
            k.x.XFlush(display)
            time.sleep(.3)
            return
        if proc.poll() is not None:
            raise RuntimeError(f"player exited with code {proc.returncode}")
        time.sleep(.04)
    raise AssertionError("game window did not appear")


def exercise(display, proc):
    def wait(seconds):
        k.x.XFlush(display)
        time.sleep(seconds)

    def key(name, pressed):
        code = k.x.XKeysymToKeycode(display, ord(name))
        assert code and k.xt.XTestFakeKeyEvent(display, code, pressed, 0)

    def click():
        for pressed in [1, 0]:
            assert k.xt.XTestFakeButtonEvent(display, 1, pressed, 0)
            wait(.03)

    # Reverse traversal from Dash must skip Guard. Arrow keys then move in screen order.
    for code in (0xff09, 0x20):
        k.tap(code)
        wait(.18)
    shift = k.x.XKeysymToKeycode(display, 0xffe1)
    assert shift and k.xt.XTestFakeKeyEvent(display, shift, 1, 0)
    wait(.12)
    k.tap(0xff09)
    wait(.18)
    assert k.xt.XTestFakeKeyEvent(display, shift, 0, 0)
    wait(.12)
    for code in (0xff0d, 0xff53, 0xff0d, 0xff51, 0xff0d, 0xff08):
        k.tap(code)
        wait(.18)
    key("w", 1)
    key("q", 1)
    wait(.22)
    key("q", 0)
    key("w", 0)
    wait(.14)
    click()
    click()
    wait(.2)
    for _ in range(4):
        assert k.xt.XTestFakeRelativeMotionEvent(display, 8, -6, 0)
        wait(.04)
    wait(.25)
    k.tap(0xff1b)  # Esc releases look.
    wait(.32)
    assert proc.poll() is None, "first Escape quit the game"
    k.tap(0xff1b)  # Esc quits after release.
    # Wine services can inherit the launcher pipes after the game exits.
    assert proc.wait(timeout=14) == 0


def run():
    assert os.environ.get("TENON_PRIVATE_XVFB") == "1"
    display = k.d = k.x.XOpenDisplay(None)
    assert display
    k.xt.XTestFakeButtonEvent.argtypes = [k.handle, c.c_uint, c.c_int, k.number]
    k.xt.XTestFakeMotionEvent.argtypes = [k.handle, c.c_int, c.c_int, c.c_int, k.number]
    k.xt.XTestFakeRelativeMotionEvent.argtypes = [k.handle, c.c_int, c.c_int, k.number]
    native = sys.argv[1] == "native"
    flags = ["--backend", "cpu", "--quality", "live"] if native else [
        "--renderer", "software", "--rays", "96", "--fx", "0"]
    with tempfile.TemporaryDirectory(prefix="tenon-mouse-") as temp:
        cmd = [*sys.argv[2:], "--window", "--width", "320", "--height", "180", "--no-audio",
               "--record", "motion.tnr", *flags]
        p = subprocess.Popen(cmd, cwd=temp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             env=dict(os.environ, SDL_VIDEODRIVER="x11"))
        try:
            window(display, p, b"First light")
            exercise(display, p)
        finally:
            if p.poll() is None:
                p.kill()
                p.wait()
        header, _, *lines = (Path(temp)/"motion.tnr").read_text().splitlines()
        assert header == "TENON 5 60"
        states = set()
        actions = []
        for line in lines:
            event, word = map(int, line.split())
            axes = (word + 32512) % 65025
            code = event // 256 % 16646400
            if code // 65025:
                actions.extend([code // 65025] * (event // 256 // 16646400))
            states.add((code // 255 % 255 - 127, axes % 255 - 127, axes // 255 - 127, code // 65025))
        print("Pointer capture", sys.argv[1], sorted(states))
        assert [action for action in actions if action != 2] == [4, 1, 4, 1], actions
        assert (127, -127, 0, 0) in states
        assert any(turn > 0 and pitch > 0 and not fire for _, turn, pitch, fire in states)


if __name__ == "__main__":
    run()
