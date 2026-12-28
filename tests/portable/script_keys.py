"""Exercise the native F6/F7 script controls in an isolated X11 display."""
import json
import os
import subprocess
import sys
import tempfile
import time

import keystrokes as keys


def run():
    assert os.environ.get("TENON_PRIVATE_XVFB") == "1"
    display = keys.d = keys.x.XOpenDisplay(None)
    assert display
    native = "play" in sys.argv
    label = b"Ember Crossing" if native else b"CPU RT"
    timing = ["--fps", "30", "--frames", "7", "--backend", "cpu"] if native else [
        "--ticks", "14", "--stride", "6", "--renderer", "software", "--save-dir", "profiles"]
    trigger = 3 if native else 9
    cmd = [*sys.argv[1:], "--window", "--width", "320", "--height", "180", "--no-audio",
           *timing, "--break", f"step:tick>={trigger}"]
    env = dict(os.environ, SDL_VIDEODRIVER="x11")
    with tempfile.TemporaryDirectory() as directory:
        proc = subprocess.Popen(cmd, cwd=directory, env=env, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try:
            for _ in range(500):
                window = keys.find(label)
                if window or proc.poll() is not None:
                    break
                time.sleep(0.04)
            assert window, "no checkpoint window"
            keys.x.XSetInputFocus(display, window, 2, 0)
            before = keys.paused_count(window)
            time.sleep(0.15)
            assert keys.paused_count(window) == before == 2
            keys.tap(0xffc4)
            for _ in range(80):
                time.sleep(0.05)
                if keys.paused_count(window) != before:
                    break
            assert keys.paused_count(window) == before + 1
            # Adventure binds Q / U to left / jump. Hold both through resume.
            if not native:
                for char in "qu":
                    code = keys.x.XKeysymToKeycode(display, ord(char))
                    assert code and keys.xt.XTestFakeKeyEvent(display, code, 1, 0)
                keys.x.XFlush(display)
                time.sleep(.12)
            keys.tap(0xffc3)
            log = proc.communicate(timeout=30)[0]
            assert proc.returncode == 0, log
            records = [json.loads(s[13:]) for s in log.splitlines() if s.startswith("TENON_SCRIPT ")]
            assert [s["tick"] for s in records] == list(range(trigger, 15)), log
            assert records[0]["break"] and not any(s["break"] for s in records[1:]), records
            if not native:
                assert any(s["values"]["move"] == -1 and s["values"]["jump"] for s in records), log
            print("Paused and stepped at", trigger, "final tick", records[-1]["tick"])
        finally:
            if proc.poll() is None:
                proc.kill()
                print(proc.communicate()[0])
            elif proc.returncode and not proc.stdout.closed:
                print(proc.stdout.read())


if __name__ == "__main__":
    run()
