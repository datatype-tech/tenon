"""End-to-end local diagnostics. No game binary contains the deliberate fault."""
import json
import os
from pathlib import Path
import resource
import shutil
import signal
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory

app, full, pc = map(Path, sys.argv[1:])


def run(*args, status=0):
    result = subprocess.run([app, "crash", *args], capture_output=True, text=True, timeout=15)
    assert result.returncode == status, (args, result.returncode, result.stdout, result.stderr)
    return result.stdout


def exercise(root):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    active = dict(os.environ, TENON_CRASH_DIR=str(root))
    disabled = dict(os.environ, TENON_CRASH_DIR="")
    symbols = root / "staff only"
    subprocess.run([full], env=active, check=True)
    for i, client in enumerate((full, pc)):
        assert subprocess.run([client, "variant"], env=disabled).returncode == i
    assert subprocess.run([full, "abort"], env=disabled).returncode == -signal.SIGABRT
    assert not list(root.glob("*.tncrash"))
    captures = []
    for client in (pc, full, full):
        result = subprocess.run([client, "abort"], env=active, timeout=10)
        assert result.returncode == -signal.SIGABRT
        new = set(root.glob("*.tncrash")) - set(captures)
        assert len(new) == 1
        report = new.pop()
        assert stat.S_IMODE(report.stat().st_mode) == 0o600
        assert str(root) not in report.read_text()
        data = json.loads(run("report", report, "--json"))
        trace = data["reports"][0]
        assert trace["signal"] == "SIGABRT" and trace["complete"]
        assert trace["resolved"] == 0 and trace["frames"]
        if client == pc:
            assert len(trace["frames"]) == 1
        captures.append(report)
    run("report", captures[0], "--require-symbols", status=77)
    incomplete = root / "truncated"
    incomplete.write_bytes(full.read_bytes()[:128])
    run("symbols", incomplete, "-o", symbols, status=2)
    run("symbols", full, pc, "-o", symbols)
    run("symbols", full, "-o", symbols)
    assert len(list(symbols.glob("*.debug"))) == 2
    data = json.loads(run("report", *captures, "--symbols", symbols, "--json"))
    assert data["groups"][0] == [1, 2] or data["groups"][0] == [0, 1, 2]
    for trace in data["reports"][1:]:
        if len(trace["frames"]) > 1:
            call = trace["frames"][trace["focus"]]
            assert "interrupt_game" in call["function"] and call["source"].startswith("fault.c:")

    # Resolve the known address on platforms without optional stack unwinding too.
    line = subprocess.check_output([full, "location"], env=active, text=True)
    header = captures[-1].read_text().splitlines()[0]
    report = root / "<copy>.tncrash"
    report.write_text(header + "\n" + line + "END\n")
    view = root / "readable.html"
    run("report", report, "--symbols", symbols, "--require-symbols", "-o", view)
    html = view.read_text()
    assert "fault.c:" in html and "interrupt_game" in html
    assert "&lt;copy&gt;" in html and "<copy>" not in html and "<script" not in html
    run("report", report, "-o", view, status=2)
    assert view.read_text() == html
    assert "interrupt_game" in run("report", report, "--image", full)
    run("report", report, "--image", pc, status=2)
    wrong = root / "wrong"
    wrong.mkdir()
    shutil.copyfile(pc, wrong / (line.split()[0] + ".debug"))
    run("report", report, "--symbols", wrong, status=2)

    game = root / "game"
    shutil.copyfile(full, game)
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "portable"))
    import crash_symbols
    crash_symbols.separate(game, symbols)
    assert crash_symbols.identify(game) == crash_symbols.identify(full)
    run("symbols", game, "-o", symbols, status=2)
    run("report", report, "--image", game, status=2)

    report.write_text(header + "\n" + line)
    data = json.loads(run("report", report, "--json", "--image", full, "--require-symbols", status=77))
    assert not data["reports"][0]["complete"]
    for payload in ("", "not a report", header + "\n", header + "\n" + line * 65,
                    header + "\n- bad/module 0000000000000000\n", "x" * 16385):
        report.write_text(payload)
        run("report", report, status=2)


with TemporaryDirectory(prefix="tenon-fault-") as directory:
    exercise(Path(directory))
