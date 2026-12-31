"""Build and execute the generated games exactly as a user would, outside the SDK."""
import json
import os
from pathlib import Path
import subprocess

import project_counterform
import project_relay
import project_flux
import project_lantern
import project_celadon
from project_rules import check_rules
from common import EXE, ROOT, check, png


def cli(where, *args, expect=0, exe=EXE):
    env = dict(os.environ, VK_DRIVER_FILES="/missing-icd", SDL_VIDEODRIVER="invalid")
    p = subprocess.run([exe, *map(str, args)], cwd=where, env=env, text=True,
                       capture_output=True, timeout=150)
    assert p.returncode == expect, (args, p.returncode, p.stdout, p.stderr)
    return p.stdout + p.stderr


def project(root):
    version = (ROOT / "bid.mod").read_text().strip().split()[-1]
    assert cli(root, "--version").strip() == f"Tenon {version}"
    doctor = json.loads(cli(root, "doctor", "--json"))
    assert doctor["ok"] and doctor["targets"][0]["target"] == "linux"
    cli(root, "doctor", "--target", "invalid", expect=2)
    cli(root, "doctor", "my-project", expect=2)
    name = "2 worlds 中文 $(echo nope)"
    game = root / name
    cli(root, "init", name)
    assert all((game / f).is_file() for f in ("bid.mod", "main.bid", "game.bid"))
    assert f"require tenon {version} .tenon/sdk" in (game / "bid.mod").read_text()
    assert not list(game.glob("*.cpp"))
    cli(root, "init", name, expect=2)
    cli(game, "check")
    cli(game, "build")
    binary = game / "build/game"
    assert binary.read_bytes()[:4] == b"\x7fELF"
    # A second launch rebuilds edited game code. No shell is involved.
    code = game / "game.bid"
    code.write_text(code.read_text().replace("First light", "Source changed"))
    (game / "main.bid").write_text('''var main() => {
    var view=import("tenon.engine.app.graphics").Graphics();
    view.allow_dlss=false;
    view.aa="fxaa";
    view.filter="mono";
    view.strength=100;
    return import("tenon.engine.app.player").launch_configured(import("game").Game(),"Optics",view);
}
''')
    (game / ".tenon/sdk").unlink()
    log = cli(root, "run", name, "--", "--demo", "--headless", "--backend", "cpu", "--frames",
              12, "--width", 96, "--height", 54, "-o", "test image.png")
    assert "Source changed" in log, log
    png(root / "test image.png", 96, 54)
    check_rules(root, game, binary, cli)
    for flag, value in (("--dlss", "on"), ("--upscaler", "dlss")):
        log = cli(root, "--plan", flag, value, exe=binary, expect=2)
        assert "disabled by the game developer" in log
    cli(root, "--backend", "cpu", "--headless", "--width", 0, exe=binary, expect=2)
    cli(root, "init", "oops", "--template", "bad", expect=2)
    assert not (root / "oops").exists()
    cli(root, "check", "absent", expect=2)
    cli(root, "build", name, "--typo", expect=2)


def crossing(root):
    game = root / "Crossing"
    cli(root, "init", "--template", "crossing", game)
    assert (game / "game/mission.bid").is_file()
    cli(root, "check", game)
    log = cli(game, "run", "--release", "--", "--headless", "--backend", "cpu",
              "--demo", "--frames", 30, "--width", 80, "--height", 45, "-o", "run.png")
    assert "Ember Crossing" in log
    png(game / "run.png", 80, 45)


def package(root):
    import shutil
    project = root / "Game 中文"
    cli(root, "init", project)
    assets = project / "assets"
    assets.mkdir()
    (assets / "story.txt").write_text("过桥")
    target = root / "new package"
    marker = assets / "outside"
    marker.symlink_to(root)
    cli(root, "package", project, "-o", target, expect=1)
    assert not target.exists()
    marker.unlink()
    cli(root, "package", project, "-o", target)
    cli(root, "package", project, "-o", target, expect=2)
    assert not (target / "game.o").exists() and not (target / "development").exists()
    cli(root, "--demo", "--headless", "--backend", "cpu", "--frames", 2, "--width", 96,
        "--height", 54, "-o", "local.png", exe=project / "build/game")
    shutil.rmtree(project)
    moved = target.rename(root / "play here")
    assert not list(moved.rglob("*.bid"))
    assert not any(item.is_symlink() for item in moved.rglob("*"))
    assert (moved / "assets/story.txt").read_text() == "过桥"
    assert (moved / "share/tenon/licenses/Jolt/LICENSE").is_file()
    for name in ("libtenon_native.so", "libembree4.so.4", "libtbb.so.12", "libphonon.so"):
        assert (moved / "lib" / name).is_file()
    binary = moved / "bin/game"
    deps = subprocess.check_output(["readelf", "-d", binary], text=True)
    assert "[$ORIGIN/../lib]" in deps, deps
    cli(root, "--demo", "--headless", "--backend", "cpu", "--frames", 2, "--width", 96,
        "--height", 54, "-o", "play.png", exe=binary)
    png(root / "play.png", 96, 54)
    assert (root / "local.png").read_bytes() == (root / "play.png").read_bytes()


def voyage(root):
    dest = root / "浪潮"
    cli(root, "init", dest, "--template", "voyage")
    assert (dest / "game/course.bid").is_file()
    intro = dest / "assets/Intro.json"
    radio = dest / "assets/Harbor.json"
    assert radio.is_file() and "Cape Light" in radio.read_text()
    assert intro.is_file() and "Beyond the breakwater." in intro.read_text()
    intro.write_text('{"version":1,"duration":1,"markers":[[0,"bell"]]}')
    cli(root, "check", dest)
    out = cli(dest, "run", "--", "--headless", "--backend", "cpu", "--demo", "--intro", "--frames", 750,
              "--width", 144, "--height", 80, "--quality", "live", "-o", "sea.png")
    assert "won | gates 5/5 | race ticks 485" in out, out
    png(dest / "sea.png", 144, 80)


def optics(root):
    name = "余晖 01"
    game = root / name
    cli(root, "init", name, "--template", "optics")
    cli(root, "check", game)
    assert (game / "assets" / "CREDITS.txt").is_file()
    assert (game / "assets" / "forest_slope.hdr").stat().st_size > 1000000
    assert "0 errors" in cli(root, "assets", game, "--strict")
    log = cli(root, "run", game, "--", "--demo", "--headless", "--backend", "cpu",
              "--no-audio", "--quality", "live", "--width", 160, "--height", 90,
              "--frames", 7, "--fps", 1, "--watch", "optics", "--trace", "observation.json",
              "-o", "glass.png")
    assert "Afterglow | 420 ticks | lens 2" in log, log
    png(root / "glass.png", 160, 90)
    assert "optics" in (root / "observation.json").read_text()


def cloister(root):
    name = "林廊 日光"
    game = root / name
    cli(root, "init", name, "--template", "cloister")
    cli(root, "check", game)
    assert "0 errors" in cli(root, "assets", game, "--strict")
    rows = json.loads((game / "assets/Walk.tnw").read_bytes())["regions"]
    assert len(rows) == 5 and set(rows[0]["files"]) < set(rows[1]["files"])
    def layer(index):
        return next(item for item in rows[index]["layers"] if item["name"] == "Span5")
    assert layer(0)["level"] == "Distant.tnm" and layer(1)["level"] == "Bay.tnm"
    assert layer(0)["pos"] == layer(1)["pos"]
    log = cli(root, "run", game, "--release", "--", "--demo", "--headless", "--backend", "cpu",
              "--no-audio", "--quality", "live", "--width", 160, "--height", 90,
              "--frames", 84, "--fps", 6, "--watch", "walk", "--trace", "walk.json", "-o", "end.png")
    assert "Cloister | 840 ticks | 暮门 | visits 5 | warm 4" in log, log[-1100:]
    png(root / "end.png", 160, 90)
    events = json.loads((root / "walk.json").read_bytes())["traceEvents"]
    stats = [e["args"]["regions"] for e in events if e["name"] == "trace"]
    assert len(stats) == 84 and stats[-1]["hits"] == 4 and stats[-1]["failed"] == 0
    assert stats[0]["readBytes"] < stats[-1]["readBytes"]
    assert stats[0]["reused"] == stats[0]["reusedBytes"] == 0
    assert stats[-1]["reused"] >= 45 and stats[-1]["reusedBytes"] > 220*1024*1024
    assert all(s["bytes"] <= s["budget"] == 9000*1024 for s in stats)
    assert {e["args"]["script"]["values"]["zone"] for e in events if e["name"] == "checkpoint"} >= {
        row["name"] for row in rows}
    sparse = cli(root, "--demo", "--headless", "--backend", "cpu", "--no-audio", "--quality", "live",
                 "--width", 160, "--height", 90, "--frames", 14, "--fps", 1, "-o", "sparse.png",
                 exe=game / "build/game")
    assert "840 ticks | 暮门 | visits 5 | warm 4" in sparse and "held 0" in sparse, sparse
    png(root / "sparse.png", 160, 90)


check(dict(project=project, project_cloister=cloister, project_optics=optics, project_voyage=voyage,
           project_celadon=lambda root: project_celadon.check(root, cli),
           project_lantern=lambda root: project_lantern.check(root, cli),
           project_flux=lambda root: project_flux.check(root, cli),
           project_relay=lambda root: project_relay.check(root, cli),
           project_counterform=lambda root: project_counterform.check(root, cli),
           project_game=crossing, project_package=package))
