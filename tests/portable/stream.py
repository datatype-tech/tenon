"""Stream one sculpture in relocated native, HTTP and offline game packages."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

cli = Path(sys.argv[1]).resolve()
source = Path(__file__).resolve().parents[2]
mesh = source / "samples/meridian/assets/marble_bust_01/marble_bust_01.gltf"


def run(*cmd):
    env = dict(os.environ, WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    result = subprocess.run(cmd, cwd=root, capture_output=True, env=env, text=True, timeout=240)
    assert result.returncode == 0, (cmd, result.returncode, result.stdout, result.stderr)
    return result.stdout


def play(*cmd):
    result = run(*cmd, "--headless", "--width", "240", "--height", "135", "--rays", "128",
                 "--ticks", "6", "--stride", "1", "--debug", "--renderer", "software", "--no-audio")
    assert "Marble | 6 frames" in result and "pages 6/525" in result, result


with tempfile.TemporaryDirectory(prefix="tenon-stream-") as work:
    root = Path(work)
    project = root / "Marble"
    run(cli, "init", project)
    shutil.copyfile(Path(__file__).with_name("paged.bid"), project / "game.bid")
    (project / "assets").mkdir(exist_ok=True)
    model = project / "assets/Marble.tvg"
    run(cli, "cluster", mesh, "-o", model)
    (project / "tenon.stream").write_text("assets/Marble.tvg\n")
    release = root / "Release"
    run(cli, "package", project, "--target", "all", "-o", release)
    run(cli, "package", project, "--target", "linux-live", "-o", root / "live")
    run(cli, "package", project, "--target", "web", "-o", root / "Game.html")
    bundle = release.rename(root / "Moved 雕像")
    expected = list((bundle / "web/pages/index.txt").read_text().splitlines())
    assert len(expected) > 10
    for target in (bundle / "web", bundle / "windows", bundle / "linux/bin", root / "live"):
        actual = list((target / "pages/index.txt").read_text().splitlines())
        assert expected == actual
        sizes = [(target / "pages" / name).stat().st_size for name in actual]
        assert 0 < min(sizes) and max(sizes) <= 65536
        assert model.stat().st_size * .9 < sum(sizes) < model.stat().st_size
    # Rebuilding the same folder without the manifest must be self-contained.
    (project / "tenon.stream").unlink()
    run(cli, "package", project, "--target", "web", "-o", root / "embedded")
    assert not (root / "embedded/pages").exists()
    assert (root / "embedded/game.wasm").stat().st_size > (bundle / "web/game.wasm").stat().st_size + 1500000
    shutil.rmtree(project)
    play(root / "live/game")
    play(bundle / "linux/bin/game-live")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        play("xvfb-run", "-a", wine, bundle / "windows/game.exe")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        print(run("node", Path(__file__).with_suffix(".mjs"), bundle / "web", root / "Game.html"))
