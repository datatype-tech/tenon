"""Test the native, interpreter-free Windows acceptance kit on a real export."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile


def run(*args, code=0):
    p = subprocess.run(args, cwd=root, text=True, errors="replace", env=env, timeout=240, capture_output=True)
    assert p.returncode == code, (args, p.returncode, p.stdout, p.stderr)
    return p.stdout


def digest(f):
    return sha256(f.read_bytes()).hexdigest()


def compare(report, gpu):
    baseline = root / "Linux"
    out = root / "captures.html"
    record = json.loads((baseline/"record.json").read_bytes())
    rows = {row["id"]: row for row in record["tests"]}
    channels = ["--channel", "cpu"]
    if gpu.get("computeVerified") and rows["linux-gpu"]["metrics"].get("computeVerified"):
        channels += ["--channel", "gpu"]
    args = [exe, "qualify", "compare", report.parent, "--reference", baseline, *channels, "--json"]
    check = json.loads(run(*args, "--pixels", "-o", out))
    assert len(check["captures"]) == len(channels)//2 and not check["failed"]
    for i, data in enumerate(check["captures"]):
        source, current = data["sources"]
        assert source["recording"] == current["recording"] == digest(report.with_name("game.tnr"))
        assert source["binary"] != current["binary"] and current["build"] == version
        if i == 0:
            assert data["equal"] == 320*180 and not data["changed"]
        else:
            assert current["status"] == "blocked"
    assert version not in out.read_text()
    bad = root / "bad.html"
    for name in ("cpu.png", "game.tnr", "replay.json", "repeat.png"):
        file = report.with_name(name)
        original = file.read_bytes()
        file.write_bytes(b"bad")
        run(*args, "-o", bad, code=1)
        file.write_bytes(original)
    tape = report.with_name("game.tnr")
    initial = report.read_bytes()
    source = json.loads(initial)
    report.write_text(json.dumps(dict(source, clientProfile="full-hd")))
    run(*args, "-o", bad, code=1)
    report.write_bytes(initial)
    trace = report.with_name("replay.json")
    data = trace.read_bytes()
    assert b'"rays":160' in data
    trace.write_bytes(data.replace(b'"rays":160', b'"rays":128'))
    run(*args, "-o", bad, code=1)
    trace.write_bytes(data)
    original = tape.read_bytes()
    tape.write_bytes(original + b"!")
    changed = json.loads(report.read_bytes())
    changed["tests"][0]["metrics"]["recording"] = digest(tape)
    report.write_text(json.dumps(changed))
    run(*args, "-o", bad, code=1)
    tape.write_bytes(original)
    report.write_bytes(initial)
    run(*args, "--channel", "cpu", "-o", bad, code=2)
    run(*args, "--channel", "dlss", "-o", bad, code=1)
    assert not bad.exists()
    return out


def launch(check):
    run(*check, code=77)
    report, = folder.glob("Test-*/record.json")
    player = folder / "windows/game.exe"
    data = json.loads(report.read_bytes())
    assert data["build"] == version and data["sha256"]["client"] == digest(player)
    ui = report.with_name("Report.html").read_text()
    assert report.read_text() in ui and version not in ui
    cpu, gpu = data["tests"]
    assert (cpu["id"], cpu["status"]) == ("emulated", "pass")
    assert cpu["metrics"] == dict(image=digest(report.with_name("cpu.png")), frames=4,
                                  recording=digest(report.with_name("game.tnr")), offlineAudioFrames=19200)
    assert (gpu["id"], gpu["status"]) == ("emulated-gpu", "blocked")
    if gpu["metrics"].get("computeVerified"):
        assert gpu["metrics"]["frames"] == 4
        assert gpu["metrics"]["sha256"] == digest(report.with_name("gpu.png"))
    print(cpu, gpu, flush=True)
    run(exe, "qualify", "report", report, "--require", "windows", "-o", root / "gate.html", code=77)
    run(exe, "qualify", "report", report, "--require", "emulated", "-o", root / "compat.html")
    review = compare(report, gpu["metrics"])
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        run("node", Path(__file__).with_suffix(".mjs"), report.with_name("Report.html"), version, review)
    with player.open("ab") as f:
        f.write(b"changed")
    assert "does not match" in run(*check, code=1)
    assert len(list(folder.glob("Test-*"))) == 1


exe = Path(sys.argv[1]).resolve()
version = '版本 4 · "</script>"'
with TemporaryDirectory(prefix="tenon-win-kit-") as tmp:
    root = Path(tmp)
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    project = root / "Meridian"
    run(exe, "init", project, "--template", "meridian")
    run(exe, "mipmap", project / "assets/fern_02/opacity.png", "-o", project / "assets/Leaf.tvt")
    (project / "tenon.stream").write_text("assets/Leaf.tvt\n")
    run(exe, "build", project, "--target", "windows", "--release")
    src = project / "build/windows"
    game = src / "game.exe"
    out = root / "Check.zip"
    command = (exe, "qualify", "kit", "--build", version, "--client", game, "-o", out)
    stray = src / "previous.tnr"
    stray.write_bytes(b"do not include")
    run(*command, code=1)
    assert not out.exists()
    stray.unlink()
    block = next((src / "pages").glob("*.tpg"))
    raw = block.read_bytes()
    block.write_bytes(b"?" + raw[1:] if raw[:1] != b"?" else b"!")
    run(*command, code=1)
    assert not out.exists()
    block.write_bytes(raw)
    run(*command)
    folder = root / "测试 A" / "Tenon-Check"
    with ZipFile(out) as kit:
        assert kit.testzip() is None
        kit.extractall(folder.parent)
    expected = {p.relative_to(src):digest(p) for p in src.rglob("*") if p.is_file()}
    actual = folder / "windows"
    assert expected == {p.relative_to(actual):digest(p) for p in actual.rglob("*") if p.is_file()}
    assert (folder / "TenonCheck.exe").read_bytes()[:2] == b"MZ"
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        source = Path(__file__).resolve().parents[2]
        motor = root / "feedback.exe"
        run(os.getenv("TENON_WIN_CC", "x86_64-w64-mingw32-gcc"), "-std=gnu17", "-O2",
            "-I", source/"portable/src", "-I", source/"native", source/"tests/native/rumble_win.c",
            "-o", motor)
        run("xvfb-run", "-a", wine, motor)
        run(exe, "build", project, "--target", "linux-live", "--release")
        run(exe, "qualify", "run", "--client", project/"build/linux-live/game",
            "--build", "baseline", "--evidence", "-o", root/"Linux")
        shutil.rmtree(project)
        launch(("xvfb-run", "-a", wine, folder / "TenonCheck.exe", "--batch"))
