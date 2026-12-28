"""Run actual script probes without interfering with offline rendering or replay."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

from common import EXE, ROOT, check


def test(root):
    def run(*flags, code=0):
        args = [EXE, "play", "--headless", "--backend", "cpu", "--frames", "10", "--fps", "30",
                "--width", "160", "--height", "90", "--no-audio", *flags]
        p = subprocess.run(args, text=True, cwd=root, capture_output=True, timeout=40)
        assert p.returncode == code, (args, p.returncode, p.stdout, p.stderr)
        return [json.loads(line[13:]) for line in p.stdout.splitlines() if line.startswith("TENON_SCRIPT ")]

    assert not run("--demo", "--record", "a.tnr", "-o", "a.png")
    trace = run("--demo", "--trace", "frames.json", "--break", "step:tick>=11", "--record", "b.tnr", "-o", "b.png")
    assert len(trace) == 10 and trace[0]["break"] and sum(e["break"] for e in trace) == 1
    assert [e["tick"] for e in trace] == list(range(11, 21))
    assert all(e["point"] == "step" and "jump" in e["values"] for e in trace)
    events = json.loads((root / "frames.json").read_bytes())["traceEvents"]
    records = [e["args"] for e in events if e["cat"] == "tenon.script"]
    assert [e["script"] for e in records] == trace
    assert [e["frame"] for e in records] == [n // 2 for n in range(10, 20)]
    for ext in ("tnr", "png"):
        assert (root / f"a.{ext}").read_bytes() == (root / f"b.{ext}").read_bytes()
    watched = run("--replay", "b.tnr", "--watch", "step:tick==11", "-o", "c.png")
    assert watched == [{**trace[0], "break": False}], watched
    run("--watch", "step:tick>", code=2)
    run("--watch", "step", "--break", "step", code=2)
    if shutil.which("xvfb-run") and shutil.which("xauth") and Path("/usr/lib/x86_64-linux-gnu/libXtst.so.6").exists():
        env = dict(os.environ, TENON_PRIVATE_XVFB="1")
        subprocess.run(["xvfb-run", "-a", sys.executable, "-B", ROOT / "tests/portable/script_keys.py", EXE, "play"],
                       cwd=root, env=env, check=True, timeout=65)


check({"scripts": test})
