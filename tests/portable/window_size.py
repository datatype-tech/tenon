"""Exercise the actual SDL window in a dedicated 1280 x 720 Xvfb server."""
import ctypes as c
import os
from pathlib import Path
import subprocess
import sys
import time

from PIL import Image
import keystrokes as keys

assert os.environ.get("TENON_PRIVATE_XVFB") == "1"
x = keys.x
x.XResizeWindow.argtypes = [keys.handle, keys.number, c.c_uint, c.c_uint]
keys.d = d = x.XOpenDisplay(None)
assert d


def title(w):
    name = c.c_char_p()
    if x.XFetchName(d, w, c.byref(name)) and name.value:
        result = name.value
        x.XFree(name)
        return result
    return b""


def wait_for(proc, pattern):
    last = b""
    for _ in range(400):
        if proc.poll() is not None:
            break
        w = keys.find(b"CPU RT")
        if w:
            last = title(w)
            if pattern in last:
                print(last, flush=True)
                return w
        time.sleep(.04)
    raise AssertionError((pattern, last, proc.poll()))


def run(rays, width, height, *args):
    target = Path("window.png")
    target.unlink(missing_ok=True)
    with subprocess.Popen([*sys.argv[1:], "--debug", "--renderer", "software", "--no-audio",
                           "--rays", rays, "--capture", target, *args]) as proc:
        try:
            w = wait_for(proc, b"320x180  320 rays" if args else b"1024x576  112 rays")
            x.XSetInputFocus(d, w, 2, 0)
            if win:
                keys.tap(0xffc8)  # F11
            else:
                for size in [(848, 480), (704, 500), (688, 500)]:
                    assert x.XResizeWindow(d, w, *size)
                    x.XFlush(d)
                    time.sleep(.02)
            wait_for(proc, f"{width}x{height}".encode())
            time.sleep(.26)
            keys.tap(0xffc6)  # F9
            wait_for(proc, b"albedo")
            time.sleep(.12)
            keys.tap(0xff1b)
            assert proc.wait(timeout=20) == 0
            with Image.open(target) as image:
                assert image.size == (width, height), image.size
                assert image.convert("RGB").getbbox()
        finally:
            if proc.poll() is None:
                proc.kill()


win = sys.argv[-1].lower().endswith(".exe")
run("112", 1280 if win else 688, 720 if win else 387)
run("native", 320, 180, "--width", "320")
