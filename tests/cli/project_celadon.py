"""Initialize Celadon outside the SDK and check the linked material collection with real frames."""
import json
from common import png, ROOT


def check(root, cli):
    project = root / "釉面 Celadon"
    cli(root, "init", project, "--template", "celadon")
    source = ROOT / "templates/celadon"
    for name in ("bid.mod", "main.bid", "game.bid", "tenon.assets", "assets/Glaze.material.json",
                 "assets/Stage.film.json", "assets/Stage.tnm"):
        assert (project / name).read_bytes() == (source / name).read_bytes()
    report = cli(root, "assets", project, "--strict")
    assert "0 errors" in report and "warning" not in report, report
    movie = project / "assets/Stage.film.json"
    scene = project / "assets/Stage.tnm"
    original = movie.read_bytes()
    frames = []
    for t in (0, 2, 4, 6):
        dest = root / f"celadon-{t}.png"
        cli(root, "render", "--scene", scene, "--timeline", movie, "--backend", "cpu",
            "--headless", "--quality", "photo", "--time", t, "--frames", 1, "--fps", 24,
            "--once", "--width", 192, "--height", 108, "--spp", 1, "--bounces", 1, "-o", dest)
        png(dest, 192, 108)
        frames.append(dest.read_bytes())
    assert frames[0] == frames[3] and len(set(frames)) == 3
    assert movie.read_bytes() == original
    film = json.loads(original)
    assert film["collections"] == [["Inlays", ["Bronze", "Ceramic"]]]
    film["duration"] = 8
    movie.write_text(json.dumps(film))
    run = cli(root, "run", project, "--", "--headless", "--backend", "cpu", "--width", 192,
              "--height", 108, "--frames", 7, "--fps", 1, "--no-audio", "--demo", "-o", "glaze.png")
    assert "Celadon | 420 ticks | sample 420" in run, run
    png(root / "glaze.png", 192, 108)
