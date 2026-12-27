"""Run inside a private Xvfb server. Exercise keyboard routing in a real player window."""
import ctypes as c
import os
import re
from pathlib import Path
import subprocess
import sys
import time

x = c.CDLL("libX11.so.6")
xt = c.CDLL("libXtst.so.6")
handle, number = c.c_void_p, c.c_ulong
x.XOpenDisplay.restype = handle
x.XDefaultRootWindow.argtypes = [handle]
x.XDefaultRootWindow.restype = number
x.XQueryTree.argtypes = [handle,number,c.POINTER(number),c.POINTER(number),
                        c.POINTER(c.POINTER(number)),c.POINTER(c.c_uint)]
x.XFetchName.argtypes = [handle,number,c.POINTER(c.c_char_p)]
x.XSetInputFocus.argtypes = [handle,number,c.c_int,number]
x.XFlush.argtypes = [handle]
x.XFree.argtypes = [handle]
x.XKeysymToKeycode.argtypes = [handle,number]
x.XKeysymToKeycode.restype = c.c_ubyte
xt.XTestFakeKeyEvent.argtypes = [handle,c.c_uint,c.c_int,number]


class Attributes(c.Structure):
    """XWindowAttributes from Xlib.h, including the fields after map_state."""
    _fields_ = [
        ("geometry", c.c_int * 6), ("visual", handle), ("root", number),
        ("gravity", c.c_int * 4), ("planes", number), ("pixel", number),
        ("save_under", c.c_int), ("colormap", number), ("map_installed", c.c_int),
        ("map_state", c.c_int), ("masks", c.c_long * 3),
        ("override_redirect", c.c_int), ("screen", handle),
    ]


x.XGetWindowAttributes.argtypes = [handle, number, c.POINTER(Attributes)]


def find(label=b"Showcase"):
    root, parent = number(), number()
    items = c.POINTER(number)()
    count = c.c_uint()
    if not x.XQueryTree(d, x.XDefaultRootWindow(d), c.byref(root), c.byref(parent),
                        c.byref(items), c.byref(count)):
        return
    try:
        for i in range(count.value):
            title = c.c_char_p()
            if x.XFetchName(d, items[i], c.byref(title)) and title.value:
                value = title.value
                x.XFree(title)
                if label in value:
                    # Wine can set the title before mapping the window.
                    # XSetInputFocus requires IsViewable, including ancestors.
                    attrs = Attributes()
                    if x.XGetWindowAttributes(d, items[i], c.byref(attrs)) and attrs.map_state == 2:
                        return items[i]
    finally:
        x.XFree(items)


def tap(code):
    key = x.XKeysymToKeycode(d,code)
    assert key, code
    for down in (1,0):
        assert xt.XTestFakeKeyEvent(d,key,down,0)
    x.XFlush(d)


def paused_count(w):
    for _ in range(80):
        title = c.c_char_p()
        if x.XFetchName(d, w, c.byref(title)) and title.value:
            value = title.value
            x.XFree(title)
            if match := re.search(rb"#(\d+) +HOLD", value):
                return int(match.group(1))
        time.sleep(.05)
    raise AssertionError("player did not freeze")


def debug_keys(w):
    tap(0xffc0)  # F3
    time.sleep(.15)
    tap(0xffc3)  # F6
    before = paused_count(w)
    time.sleep(.20)
    assert paused_count(w) == before
    if "play" not in sys.argv:
        files = set(Path.cwd().glob("tenon-photo-*.png"))
        tap(0xffc5)  # F8
        for _ in range(600):
            new = set(Path.cwd().glob("tenon-photo-*.png")) - files
            if new and all(path.stat().st_size > 1000 for path in new):
                break
            time.sleep(.05)
        assert len(new) == 1
        assert paused_count(w) == before
        assert next(iter(new)).read_bytes().endswith(bytes.fromhex("49454e44ae426082"))
    tap(0xffc4)  # F7
    for _ in range(80):
        if paused_count(w) != before:
            break
        time.sleep(.05)
    time.sleep(.15)
    assert paused_count(w) == before + 1
    tap(0xffc3)
    time.sleep(.15)
    tap(0xffc0)
    time.sleep(.10)


if __name__ == "__main__":
    assert os.environ.get("TENON_PRIVATE_XVFB") == "1"
    d = x.XOpenDisplay(None)
    assert d
    tape = Path(sys.argv[1])
    proc = subprocess.Popen([*sys.argv[2:], "--width","320","--height","180","--no-audio",
                             "--record",tape],stdout=subprocess.PIPE,text=True)
    try:
        for _ in range(400):
            w = find()
            if w or proc.poll() is not None:
                break
            time.sleep(.05)
        assert w, "window did not open"
        time.sleep(.4)
        x.XSetInputFocus(d,w,2,0)
        debug_keys(w)
        tap(0xffbf)  # F2
        time.sleep(.35)
        for ch in "wind":
            tap(ord(ch))
        time.sleep(.12)
        tap(0xff0d)
        time.sleep(.45)
        tap(0xffbf)
        time.sleep(.35)
        tap(ord("k"))
        time.sleep(.12)
        tap(0xff1b)
        time.sleep(.35)
        tap(0xff1b)
        log = proc.communicate(timeout=20)[0]
        print(log,flush=True)
        assert proc.returncode == 0 and "Showcase | wind" in log
        data = tape.read_text()
        rows = [int(v) for v in data.splitlines() if v.isdecimal()]
        assert [r%256 for r in rows if r%256] == [89,96,89,90], data
        assert all((r//256)%(255*255*256)==127*256 for r in rows), data
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
