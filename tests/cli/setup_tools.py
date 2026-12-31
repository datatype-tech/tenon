"""Run the actual offline companions against the deterministic benchmark pilot."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/setup"))
from build import compile_host  # noqa: E402
from companions import prepare  # noqa: E402


def check(node, chrome, headers, esbuild):
    """Boot an unmodified launcher under a Unicode path, with no project ID or vendor code."""
    with tempfile.TemporaryDirectory(prefix="tenon-tools-") as temp:
        work = Path(temp)
        folder = work / "工具箱 1"
        folder.mkdir()
        tools = prepare(work, "linux", headers, esbuild)
        library = compile_host(work, "linux", "arcade", tools)
        launcher = folder / "Tenon-Games"
        library.rename(launcher)
        tools.installed.rename(folder / "Tools")
        standalone = folder / "Tools/Tenon-Frame-Review.html"
        assert b"fetch(" not in standalone.read_bytes()
        assert not list(folder.rglob("*.so"))
        player = folder / "Games/Meridian/game"
        player.parent.mkdir(parents=True)
        shutil.copyfile(Path(__file__).with_name("bench_player.py"), player)
        player.chmod(0o755)
        saves = work / "private"
        env = dict(os.environ, CHROME=chrome, TENON_GAME_HOME=str(saves))
        for key in ("TENON_NGX_PROJECT_ID", "TENON_NGX_MODULE_PATH", "TENON_NGX_RUNTIME_DIR", "DLSS_SDK"):
            env.pop(key, None)
        with subprocess.Popen([launcher, "--no-browser", "--lang", "zh"], env=env, text=True,
                              stdout=subprocess.PIPE) as app:
            try:
                url = app.stdout.readline().strip()
                assert url.startswith("http://127.0.0.1:")
                subprocess.run([node, ROOT / "tests/portable/setup_tools.mjs", url, "linux"],
                               check=True, timeout=110, env=env)
                assert app.wait(timeout=12) == 0 and not saves.exists()
            finally:
                if app.poll() is None:
                    app.terminate()


if __name__ == "__main__":
    check(*sys.argv[1:])
