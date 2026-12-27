"""Build a real project using a custom HUD font and web wrapper."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

app = Path(sys.argv[1]).resolve()
root = Path(__file__).resolve().parents[2]


def init(project):
    assets = project / "assets"
    assets.mkdir(exist_ok=True)
    font = root / "samples/game/fonts/DejaVuSans-Bold.ttf"
    shutil.copyfile(font, assets / "标题.ttf")
    (project / "tenon.assets").write_text("game/fonts/DroidSansFallbackFull.ttf\n")
    for file in (root / "templates/web").glob("tenon.web.*"):
        shutil.copy(file, project / file.name)
    css = project / "tenon.web.css"
    css.write_text(css.read_text() + """
@font-face { font-family: Demo; src: url("{{TENON_ASSET:标题.ttf}}") format("truetype") }
.imprint { font-family: Demo }
""")
    game = project / "game.bid"
    text = game.read_text().replace("    var begin(options) => {", """    var type=import("tenon.engine.ui.fonts").Fonts();
    var begin(options) => {
        if (!type.open_project("标题.ttf","")) return false;
""")
    text = text.replace("        return scene.world.set_local", "        const ok=scene.world.set_local")
    text = text.replace("&& capture.render(frame,scene);", """&& capture.render(frame,scene);
        if (!ok || !capture.display(frame,0)) return false;
        const hud=import("tenon.engine.ui.canvas").Canvas(frame,capture.width,capture.height);
        hud.text(type.latin,"FIRST LIGHT",15.0,27.0,11.0,0,0xffedcc,255);
        hud.text(type.han,"灯火",15.0,46.0,11.0,0,0xffffff,255);
        return true;""").replace("scene.release();","type.close(); scene.release();")
    game.write_text(text)


def test(tmp):
    project = tmp / "Staged"
    out = tmp / "Export"
    def run(*args):
        subprocess.run(args, cwd=tmp, check=True, timeout=270)
    run(app, "init", project)
    init(project)
    run(app, "package", project, "--target", "all", "-o", out)
    run(app, "package", project, "--target", "web", "-o", tmp / "offline.html")
    shutil.rmtree(project)
    page = out / "web"
    assert "data:font/ttf;base64," in (page / "theme.css").read_text()
    assert b"tenon-ready" in (page / "theme.js").read_bytes()
    assert b"{{TENON_ASSET" not in (tmp / "offline.html").read_bytes()
    common = ("--no-audio", "--headless", "--width", "320", "--height", "180")
    run(out/"linux/bin/game", *common, "--backend", "cpu", "--frames", "1", "-o", "hud.png")
    live = (*common, "--renderer", "software", "--ticks", "1", "--capture")
    run(out/"linux/bin/game-live", *live, "portable.png")
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).exists() and shutil.which("xvfb-run"):
        os.environ.setdefault("WINEPREFIX", str(tmp / "wine"))
        run("xvfb-run", "-a", wine, out/"windows/game.exe", *live, "windows.png")
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        run("node", root/"tests/portable/theme.mjs", page, tmp/"offline.html")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-theme-") as name:
        test(Path(name))
