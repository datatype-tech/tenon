"""Relocate the SDK, build all three targets, discard sources and play."""
import array
import json
import wave
from cache_probe import verify, verify_bridge
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

cmake, build, bid, template = sys.argv[1:]
here = Path(__file__).resolve().parent.parent
env = dict(os.environ, BID=bid, WINEDEBUG="-all", VK_DRIVER_FILES="/invalid")
env.pop("LD_LIBRARY_PATH", None)
env.pop("TENON_ASSETS", None)


def run(*args, ok=True, timeout=240):
    p = subprocess.run(args, check=False, capture_output=True, text=True, env=env,
                       timeout=timeout, cwd=base)
    log = p.stdout + p.stderr
    assert (p.returncode == 0) == ok, (args, p.returncode, log[-3000:])
    return log


with tempfile.TemporaryDirectory(prefix="tenon-cross-") as tmp:
    base = Path(tmp)
    sdk = base / "New SDK"
    run(cmake, "--install", build, "--prefix", sdk)
    sdk = sdk.rename(base / "Moved SDK")
    cli = sdk / "bin/tenon"
    src = base / ("Game 中文 $(ignored) " + template)
    dest = base / "Export"
    run(cli, "init", src, "--template", template)
    # An asset outside the project must never be followed into an executable.
    assets = src / "assets"
    assets.mkdir(exist_ok=True)
    (assets / "标记.txt").write_text("Tenon probe asset 983179")
    if template in ("crossing", "voyage"):
        # A voice path inside the relocated package, with morph animation
        # in one game and an off-screen narrator in the other.
        script = assets / "Intro.json"
        if template == "crossing":
            doc = json.loads((here.parent / "samples/timelines/Watch.json").read_text())
            doc["duration"] = 10
            doc["clips"][-1][1] += 4
        else:
            doc = json.loads(script.read_text())
        shutil.copy(here.parent / "samples/game/audio/steam.wav", assets / "对白.wav")
        doc["speech"] = [[0.125, "对白.wav", int(template == "crossing"), 0.8]]
        script.write_text(json.dumps(doc))
    code = src / "main.bid"
    # Refer to the probe through the same public API on every target.
    entry = code.read_text().replace("var main() =>", "private var play() =>")
    code.write_text(entry + """
var main() => {
    const path=import("tenon.engine.assets.library").project()+"/标记.txt";
    const contents=import("std.fs").read(path);
    if (!contents.starts_with("Tenon probe") || contents.bytes()!=24) return 7;
    return play();
}
""")
    original = code.read_bytes()
    manifest = (src / "bid.mod").read_bytes()
    if template == "starter":
        report = json.loads(run(cli, "doctor", "--target", "all", "--json"))
        assert report["ok"] and len(report["targets"]) == 4
        verify_bridge(run, cli, sdk)
        env["TENON_WASM_CC"] = "/missing-compiler"
        report = json.loads(run(cli, "doctor", "--target", "web", "--json", ok=False))
        assert not report["ok"] and "TENON_WASM_CC" in report["targets"][0]["error"]
        del env["TENON_WASM_CC"]
        run(cli, "run", src, "--target", "all", ok=False)
        run(cli, "build", src, "--target", "nonsense", ok=False)
        run(cli, "package", src, "--target", "web", "-o", assets / "bad", ok=False)
        link = assets / "escape"
        link.symlink_to(code)
        run(cli, "package", src, "--target", "windows", "-o", dest, ok=False)
        assert not dest.exists()
        link.unlink()
        (src / "build/web").mkdir(exist_ok=True, parents=True)
        (src / "build/web/old-source.bid").write_text("// not a runtime file")
    run(cli, "package", src, "--target", "all", "-o", dest, timeout=510)
    assert original == code.read_bytes() and manifest == (src / "bid.mod").read_bytes()
    run(cli, "package", src, "--target", "all", "-o", dest, ok=False)
    if template == "starter":
        verify(run, cli, src)
        page = base / "游戏 demo.html"
        run(cli, "package", src, "--target", "web", "-o", page)
        assert page.is_file() and b'id="tenon-licenses"' in page.read_bytes()
        env["TENON_OFFLINE"] = str(page)
        standalone = base / "Linux standalone"
        run(cli, "package", src, "--target", "linux-live", "-o", standalone)
        assert (standalone / "licenses/SDL3.txt").is_file()
        assert (standalone / "game").read_bytes() == (dest / "linux/bin/game-live").read_bytes()
    for item in ("web/game.wasm", "windows/game.exe", "linux/bin/game-live", "linux/bin/game"):
        assert os.fsencode(sdk) not in (dest / item).read_bytes(), item
    shutil.rmtree(src)
    shutil.rmtree(sdk)
    game = dest.rename(base / "Game moved")
    assert not [p for p in game.rglob("*") if p.suffix in (".bid", ".c", ".py", ".o", ".h") and p.name!="phonon_version.h"]
    assert not any(p.is_symlink() for p in game.rglob("*"))
    assert (game / "linux/assets/标记.txt").read_text() == "Tenon probe asset 983179"
    assert (game / "linux/bin/game").read_bytes().startswith(b"\x7fELF")
    for target, item, magic in (("windows", "game.exe", b"MZ"), ("web", "game.wasm", b"\0asm")):
        data = (game / target / item).read_bytes()
        assert data.startswith(magic) and b"Tenon probe asset 983179" in data
        assert (game / target / "licenses/BID.txt").is_file()
    assert (game / "linux/share/tenon/licenses/Tenon/LICENSE").is_file()
    for player in ("web", "windows"):
        assert (game / player / "licenses/Tenon.txt").is_file()
    runtime = (here.parent / "portable/web-files.txt").read_text().splitlines()
    assert {p.name for p in (game / "web").iterdir()} == set(runtime) | {"game.wasm", "licenses"}
    desktop = game / "windows/game.exe"
    expected = {"voyage": "won | gates 5/5 | race ticks 485", "starter": "First light",
                "crossing": "won | tick 681 | hp 4 | seals 6/6 | enemies 6/6 | score 1618"}[template]
    ticks = "120" if template == "starter" else "1440"
    opts = ["--headless", "--demo", "--intro", "--width", "160", "--height", "90"]
    log = run(game / "linux/bin/game", *opts, "--quality", "live", "--backend", "cpu",
              "--frames", ticks, "--fps", "60", "--record", "linux.tnr",
              "--save-dir", "linux-save", "-o", "linux.png")
    assert expected in log and (base / "linux.png").is_file(), log
    live = game / "linux/bin/game-live"
    assert "--wind" in run(live, "--help")
    run(live, "--headless", "--wind", "inf", ok=False)
    run(live, "--headless", "--wind", "85.01", ok=False)
    run(live, "--headless", "--wind", "8.375", "--record", "wind.tnr")
    assert '"wind":8.375' in (base / "wind.tnr").read_text()
    log = run(live, *opts, "--debug", "--ticks", ticks, "--record", "live.tnr", "--save-dir", "live-save",
              "--capture", "live.png")
    assert "Tenon debug | CPU RT | 160x90" in log and expected in log and (base / "live.png").is_file(), log
    assert (base / "linux.tnr").read_bytes() == (base / "live.tnr").read_bytes()
    point = str(int(ticks)//2)
    branch = ("--headless", "--demo", "--resume", "linux.tnr", "--resume-tick", point,
              "--ticks", point, "--width", "160", "--height", "90", "--record", "branch.tnr")
    # Both games display the best score only when a slot has been enabled.
    # Use independent empty slots for the two runs to compare identical HUDs.
    run(live, *branch, "--save-dir", "branch-save", "--capture", "branch.png")
    assert (base / "linux.tnr").read_bytes() == (base / "branch.tnr").read_bytes()
    assert (base / "live.png").read_bytes() == (base / "branch.png").read_bytes()
    run(live, "--headless", "--resume-tick", point, ok=False)
    run(live, "--headless", "--resume", "linux.tnr", "--resume-tick", "99999", ok=False)
    run(live, "--headless", "--resume", "linux.tnr", "--replay", "live.tnr", ok=False)
    if template != "starter":
        assert (base / "linux-save" / (template + ".json")).read_bytes() == (
            base / "live-save" / (template + ".json")).read_bytes() == (
            base / "branch-save" / (template + ".json")).read_bytes()
    sound = ["--headless", "--demo", "--intro", "--ticks", "180", "--stride", "60", "--width", "240",
             "--layout", "stereo", "--audio-out"]
    if template != "starter":
        run(live, *sound, "mix.wav")
        with wave.open(str(base / "mix.wav"), "rb") as w:
            assert (w.getframerate(), w.getsampwidth(), w.getnchannels(), w.getnframes()) == (48000, 2, 2, 144000)
            samples = array.array("h", w.readframes(144000))
            assert min(samples) < -100 and max(samples) > 100
        run(live, "--no-audio", *sound, "silent.wav", ok=False)
        run(live, "--audio-out", "silent.wav", ok=False)
        run(live, *sound, "broken.mp3", ok=False)
        run(live, "--headless", "--demo", "--ticks", "35", "--layout", "7.1",
            "--audio-out", "surround.wav", "--width", "240")
        raw = (base / "surround.wav").read_bytes()
        assert len(raw) == 68 + 35*800*16 and raw[20:24] == bytes([254, 255, 8, 0])
    gpu = env.get("TENON_TEST_RENDERER") == "gpu" and shutil.which("xvfb-run")
    real = ["--renderer", "gpu", "--ticks", "16", "--width", "480", "--height", "270", "--fx", "1"]
    if gpu:
        run(live, "--headless", "--renderer", "gpu", ok=False)
        env.pop("VK_DRIVER_FILES")
        env.update(SDL_VIDEODRIVER="x11", SDL_AUDIODRIVER="dummy")
        log = run("xvfb-run", "-a", live, *real, "--capture", "linux-vk.png")
        assert "Vulkan compute RT" in log and (base / "linux-vk.png").stat().st_size > 2048, log
        run(live, "--headless", "--fx", "3", ok=False)
        assert "Vulkan compute RT" in run(live, "--headless", *real, "--stride", "16")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        if "WINEPREFIX" not in env:
            env["WINEPREFIX"] = str(base / "wine")
        if gpu:
            log = run("xvfb-run", "-a", wine, desktop, *real, "--capture", "win-vk.png")
            assert "Vulkan compute RT" in log and (base / "win-vk.png").stat().st_size > 2048, log
        log = run("xvfb-run", "-a", wine, desktop, *opts, "--debug", "--ticks", ticks,
                  "--record", "windows.tnr", "--save-dir", "win-save", "--capture", "windows.png")
        assert (base / "linux.tnr").read_bytes() == (base / "windows.tnr").read_bytes()
        (base / "branch.tnr").unlink()
        run("xvfb-run", "-a", wine, desktop, *branch, "--save-dir", "win-branch",
            "--capture", "win-branch.png")
        assert (base / "linux.tnr").read_bytes() == (base / "branch.tnr").read_bytes()
        assert (base / "windows.png").read_bytes() == (base / "win-branch.png").read_bytes()
        if template != "starter":
            run("xvfb-run", "-a", wine, desktop, *sound, "win-mix.wav")
            a = array.array("h", (base / "win-mix.wav").read_bytes()[44:])
            assert len(a) == len(samples) and max(abs(x-y) for x,y in zip(a,samples)) <= 1
            assert (base / "linux-save" / (template + ".json")).read_bytes() == (
                base / "win-save" / (template + ".json")).read_bytes() == (
                base / "win-branch" / (template + ".json")).read_bytes()
        assert "Tenon debug | CPU RT | 160x90" in log and expected in log and (base / "windows.png").is_file(), log
    if shutil.which("node") and shutil.which("google-chrome"):
        env["TENON_TEST_TAPE"] = str(base / "linux.tnr")
        print(run("node", here / "portable/browser.mjs", game / "web", template))
