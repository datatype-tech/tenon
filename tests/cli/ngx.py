"""Validate an actual NGX evaluation sequence without treating a plan as hardware evidence."""
from pathlib import Path
import json
import os
import re
import subprocess
import sys
import tempfile


def main():
    engine, mode, rr, multiplier = sys.argv[1:5]
    dynamic = sys.argv[5:] == ["dynamic"]
    count = 14 if dynamic else 3
    with tempfile.TemporaryDirectory() as folder:
        output = Path(folder) / "traced.png"
        args = [engine, "--backend", "nvidia", "--dlss", mode, "--dlss-rr", rr,
                "--frame-generation", multiplier, "--width", "1920", "--height", "1080"]
        if multiplier == "auto":
            args.extend(["--frame-target", "240"])
        path = Path(folder) / "trace.json"
        if dynamic:
            args.extend(["--dlss-target", "1000"])
        env = dict(os.environ, TENON_NGX_TRACE="1", SDL_VIDEODRIVER="dummy")
        for opts in (["--dlss-info"], ["--frames", str(count), "--trace", path, "--spp", "1", "--bounces", "1",
                                       "--orbit", "5", "--headless" if multiplier == "off"
                                       else "--window", "-o", output]):
            run = subprocess.run(args + opts, capture_output=True, text=True, env=env, timeout=120)
            log = run.stderr + run.stdout
            print(log)
            if run.returncode == 77 and opts[0] == "--dlss-info":
                return 77
            assert run.returncode == 0 and "VUID-" not in log, log
            if opts[0] == "--dlss-info":
                assert "NGX startup OK" in log, log
                continue
            frames = re.findall(r"NGX: evaluated (\d+x\d+) -> 1920x1080 reset=(\d)", log)
            assert [reset for size, reset in frames] == ["1"] + ["0"] * (count - 1), frames
            if dynamic:
                match = re.search(r"input range (\d+)x(\d+)\.\.(\d+)x(\d+) target=1000", log)
                low, short, high, tall = map(int, match.groups())
                inputs = [tuple(map(int, size.split("x"))) for size, _ in frames]
                assert inputs[0] == (high, tall)
                assert all(low <= w <= high and short <= h <= tall for w, h in inputs)
                assert len(set(inputs)) >= 2, inputs
            else:
                assert len({size for size, reset in frames}) == 1
            events = json.loads(path.read_bytes())["traceEvents"]
            jobs = [e["args"] for e in events if e.get("cat") == "tenon" and e["name"] == "trace"]
            assert [(job["filmWidth"], job["filmHeight"]) for job in jobs] == [
                tuple(map(int, size.split("x"))) for size, _ in frames]
            if mode == "dlaa":
                assert frames[0][0] == "1920x1080"
            if rr == "on":
                assert " + RR " in log
            if multiplier == "auto":
                expected = re.findall(r"Tenon NGX: adaptive factor=(\d+) hz=240", log)
                assert len(expected) == 3 and all(1 <= int(n) <= 6 for n in expected)
                active = [n for n in expected if int(n) > 1]
                draws = re.findall(r"Tenon NGX: generated=(\d+) reset=(\d+)", log)
                assert len(draws) == len(active) and draws[0] == ("0", "1")
                for (count, reset), factor in zip(draws, active):
                    assert int(count) == (0 if reset == "1" else int(factor) - 1)
            elif multiplier != "off":
                interpolated = str(int(multiplier[0]) - 1)
                assert re.findall(r"NGX: generated=(\d+)", log) == ["0"] + [interpolated] * (count - 1)
            assert output.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    return 0


if __name__ == "__main__":
    sys.exit(main())
