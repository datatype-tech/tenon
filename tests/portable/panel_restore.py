"""Re-open the real desktop renderer with saved, rejected and command-line profiles."""
import os
from pathlib import Path
import subprocess
import time
import tempfile
import keystrokes as keys


def exercise(game):
    profile = Path("saves/tenon-dlss.v1")
    assert profile.read_bytes().split()[:2] == [b"5", b"0"]
    saved = profile.read_bytes()
    cases = (
        (saved, b" dlaa ", False, ()),
        (saved, b" fxaa ", False, ("--dlss", "off")),
        (b"4 0 0 0 0 0 0 0\n", b" dlss ", True, ()),
        (b"1 1 0 68 60 3 120 0\n", b" dlss ", False, ()),
        (b"5 0 0 0 0 0 0 0\nextra", b" dlss ", False, ()),
    )
    env = dict(os.environ, TENON_TEST_PANEL="1", TENON_TEST_GUIDES="1")
    for contents, label, retry, extra in cases:
        profile.write_bytes(contents)
        args = [*game, "--no-audio", "--debug", "--width", "320", "--height", "180",
                "--save-dir", "saves", "--renderer", "gpu", *extra]
        with tempfile.TemporaryFile() as output, subprocess.Popen(
            args, env=env, stdout=output, stderr=subprocess.STDOUT
        ) as child:
            try:
                deadline = time.monotonic() + 65
                while time.monotonic() < deadline and child.poll() is None:
                    window = keys.find(label)
                    if window:
                        keys.x.XSetInputFocus(keys.d, window, 2, 0)
                        time.sleep(.1)
                        keys.tap(0xff1b)
                        break
                    time.sleep(.08)
                else:
                    output.seek(0)
                    raise AssertionError((contents, label, child.poll(), output.read()[-1500:]))
                child.wait(timeout=25)
                output.seek(0)
                log = output.read()
                assert child.returncode == 0, log[-1300:]
                assert (b"retrying project settings" in log) == retry, log[-1300:]
                assert b"VUID-" not in log and b"SYNC-HAZARD" not in log, log[-1300:]
                assert profile.read_bytes() == contents
            finally:
                if child.poll() is None:
                    child.kill()
    print("Saved DLAA, CLI override, unavailable profile rollback, invalid target and extra bytes verified")
