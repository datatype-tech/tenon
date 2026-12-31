"""Run a standalone game after moving it out of the project and SDK."""
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import wave

app = Path(sys.argv[1]).resolve()
target = sys.argv[2]
arm64 = target == "linux-arm64"


def run(*args, fail=False):
    result = subprocess.run(args, cwd=root, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(result.stdout, flush=True)
    assert (result.returncode == 0) != fail
    return result.stdout


with tempfile.TemporaryDirectory(prefix="tenon-player-") as tmp:
    root = Path(tmp)
    report = json.loads(run(app, "doctor", "--json"))
    assert report["ok"] and report["targets"][0]["target"] == target
    motion = root / "Motion"
    run(app, "init", motion, "--template", "motion")
    rig = motion / "assets/Courier.physics.json"
    good = json.loads(run(app, "preflight", motion, "--json"))
    assert good["ok"] and "assets/Courier.physics.json" in good["checked"]
    model = json.loads(rig.read_bytes())
    model["joints"][0]["b"] = "Missing"
    rig.write_text(json.dumps(model), encoding="utf-8")
    bad = json.loads(run(app, "preflight", motion, "--json", fail=True))
    assert not bad["ok"] and "assets/Courier.physics.json" in str(bad["issues"])
    project = root / "新的 Project"
    dest = root / "Test output"
    run(app, "init", project, "--template", "meridian")
    # Legacy projects build against the managed compatibility view on each ABI.
    mod = project / "bid.mod"
    old = "package game 1.2.3\nrequire tenon 0.1.0 .tenon/sdk\n"
    mod.write_text(old)
    run(app, "package", project, "--target", "all", "-o", dest, fail=True)
    assert not dest.exists()
    assert "compatibility" in run(app, "package", project, "-o", dest)
    assert mod.read_text() == old
    run(app, "upgrade", project, "--dry-run")
    assert mod.read_text() == old
    run(app, "upgrade", project)
    assert mod.read_text() != old and mod.read_text().startswith("package game 1.2.3")
    assert (dest / "licenses/SDL3.txt").is_file()
    assert (dest / "licenses/meshoptimizer.txt").is_file()
    with (dest / "game").open("rb") as data:
        header = data.read(20)
        assert header[:6] == b"\x7fELF\x02\x01" and int.from_bytes(header[18:20], "little") == (183 if arm64 else 62)
    if shutil.which("dpkg-deb") and shutil.which("readelf"):
        run(app, "ship", dest, "--target", "linux", "--id", "test.game", "--version", "1.1.1", "-o", root / "out")
        deb, = (root / "out").glob("*.deb")
        arch = "arm64" if arm64 else "amd64"
        assert deb.name.endswith("_" + arch + ".deb") and run("dpkg-deb", "-f", deb, "Architecture").strip() == arch
    config = report["targets"][0]["format"]
    if "link only" not in config:
        flags = ["--headless", "--renderer", "software", "--demo", "--ticks", "4", "--stride", "4",
                 "--width", "224", "--height", "126", "--capture"]
        run(app, "run", project, "--release", "--", *flags, "source.png")
        shutil.rmtree(project)
        game = dest.rename(root / "renamed") / "game"
        launcher = [sys.executable, "-B", Path(__file__).resolve().parents[2] / "portable/arm64.py"] if arm64 else []
        run(*launcher, game, *flags, "game.png", "--record", "run.tnr", "--audio-out", "sound.wav")
        image = (root / "game.png").read_bytes()
        assert image == (root / "source.png").read_bytes()
        assert image[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", image[16:24]) == (224, 126)
        assert len(image) > 1000 and (root / "run.tnr").stat().st_size > 10
        with wave.open(str(root / "sound.wav"), "rb") as audio:
            assert audio.getframerate() == 48000 and audio.getnframes() > 0
