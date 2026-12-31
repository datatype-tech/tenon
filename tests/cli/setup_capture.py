"""Run the installed frame tools on the Linux player without a display or hardware adapter."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile
from capture_clock import replay

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/setup"))
from build import compile_host  # noqa: E402


def check(engine, node, chrome):
    with tempfile.TemporaryDirectory(prefix="tenon-frames-") as folder:
        work = Path(folder)
        project = work / "帧序列 Night Quay"
        scripts = ROOT / "tests/portable"
        subprocess.run([engine, "init", project, "--template", "lantern"], check=True)
        subprocess.run([engine, "build", project, "--target", "linux-live", "--release"], check=True)
        library = work / "游戏库"
        library.mkdir()
        target = library / "Games/Night Quay"
        shutil.copytree(project / "build/linux-live", target)
        app = compile_host(work, "linux", "arcade")
        launcher = library / "Tenon-Games"
        app.rename(launcher)
        saves = work / "users"
        out = work / "captures"
        env = dict(os.environ, CHROME=chrome, TENON_GAME_HOME=str(saves), TENON_SOFTWARE_THREADS="2")
        for key in ("TENON_NGX_PROJECT_ID", "TENON_NGX_MODULE_PATH", "TENON_NGX_RUNTIME_DIR", "DLSS_SDK"):
            env.pop(key, None)
        replay(target / "game", work, env)
        with subprocess.Popen([launcher, "--no-browser", "--lang", "zh"], env=env, text=True,
                              stdout=subprocess.PIPE) as child:
            try:
                url = child.stdout.readline().strip()
                assert url.startswith("http://127.0.0.1:")
                subprocess.run([node, scripts / "setup_capture.mjs", url, "linux", out, "software"],
                               check=True, timeout=140, env=env)
                assert child.wait(timeout=12) == 0 and not saves.exists()
            finally:
                if child.poll() is None:
                    child.terminate()
        with ZipFile(out / "Tenon-lantern-2-native-frames.zip") as archive:
            assert not archive.testzip()
            doc = json.loads(archive.read("review.json"))
            assert (doc["width"], doc["height"], doc["backend"]) == (480, 270, "cpu")
            assert doc["rendered"] == len(doc["items"]) == 16
            for i, item in enumerate(doc["items"]):
                assert item["index"] == i and item["file"] == f"frame_{i:06d}.png"
                assert item["source"] == "rendered"


if __name__ == "__main__":
    check(*sys.argv[1:])
