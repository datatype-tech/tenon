"""Exercise asset decoding, directional lighting and gain in both lightweight players."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from PIL import Image

from material import env, run
from dome import fixture
from textures import checker


with tempfile.TemporaryDirectory(prefix="tenon-panorama-") as directory:
    root = Path(directory)
    project = root / "Panorama"
    run(sys.argv[1], "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project / "game.bid")
    (project / "assets").mkdir()
    (project / "assets/grid.png").write_bytes(checker())
    fixture(project / "assets/dome.hdr", lambda x, y: (144, 64, 18, 129))
    source = root / "Source.tnm"
    source.write_text("""level Source {
        entity Sky {type=sky; zenith=0,0,0; horizon=0,0,0; ground=0,0,0;}
        entity Wall {type=box; size=6,6,0.04; color=1,1,1;}
        entity Lamp {type=box; pos=0,0,1.8; size=6,6,0.1; color=0,0,0; emission=2,0,0;}
    }""")
    run(sys.argv[1], "bake", source, "--min", "-2,-2,-1", "--max", "2,2,1", "--grid", "8,8,6",
        "-o", project / "assets/light.tgi")
    run(sys.argv[1], "build", project, "--target", "linux-live", "--release")
    cli = [project / "build/linux-live/game", "--ticks", "1", "--stride", "1",
           "--no-audio", "--width", "320", "--height", "180"]
    players = [[*cli, "--headless"]]
    if env.get("TENON_TEST_RENDERER") == "gpu" and shutil.which("xvfb-run"):
        for fx in ("0", "1", "2"):
            players.append(["xvfb-run", "-a", *cli, "--renderer", "gpu", "--fx", fx])
    for index, player in enumerate(players):
        def pixels(tag, *flags):
            path = root / f"view-{index}-{tag}.png"
            run(*player, *flags, "--capture", path)
            with Image.open(path) as image:
                return [image.getpixel(pos)[:3] for pos in ((160, 90), (50, 30))]
        if index == 0 or player[-1] == "2":
            # There is no emitter in the running game, only the baked file.
            for r, g, b in pixels("baked", "--lod", "0", "--fx", "2"):
                assert r > 170 and max(g, b) < 5, (r, g, b)
        bright = pixels("normal")
        dim = pixels("low", "--demo")
        print(bright, dim)
        assert bright[0] != bright[1]
        for (r, g, b), (x, y, z) in zip(bright, dim):
            assert r > g + 18 and g > b + 18 and b > 22
            assert x < r * .8 and y < g * .8 and z < b * .8
        path = root / f"tile-{index}.png"
        run(*player, "--intro", "--capture", path)
        with Image.open(path) as grid:
            # Orthographic top view. Four colours, one repeat per two metres.
            rgb = [grid.getpixel((x, y))[:3] for x in (115, 205) for y in (45, 135)]
            assert len(set(rgb)) == 4 and min(rgb[0]) > 110, rgb
            assert rgb[1][1] > 90 and rgb[1][0] < 40, rgb
            assert rgb[2][2] > 135 and rgb[2][1] < 40, rgb
            assert rgb[3][0] > 90 and rgb[3][2] < 40, rgb
        if index == 0:
            run(*player, "--intro", "--demo", "--capture", path)
            with Image.open(path) as plane:
                lit = [plane.getpixel((x, 40))[0] for x in range(40, 280)]
                shaded = plane.getpixel((30, 90))[0]
                assert min(lit) > 50 and max(lit) - min(lit) < 4, (min(lit), max(lit))
                assert shaded < .9 * min(lit), (shaded, min(lit))

    mirror = [*cli, "--headless", "--weather", "off", "--lod", "1"]
    def center(tag, *flags):
        path = root / (tag + ".png")
        run(*mirror, *flags, "--capture", path)
        with Image.open(path) as shot:
            return shot.getpixel((160, 90))[:3]

    assert max(center("blocked", "--photo", "2", "--demo")) < 3
    r, g, b = center("reflection", "--photo", "4")
    assert r > 175 and r > g + 70 and g == b, (r, g, b)
    # The panel is behind the camera. Ray tracing must resolve it and
    # the occluder even during ordinary interactive gameplay.
    for backend in (["software","gpu"] if len(players)>1 else ["software"]):
        red, green, blue = center(backend, "--renderer", backend)
        blocked = center(backend+"-blocked", "--renderer", backend,"--demo")
        assert red > 165 and red > max(green,blue)+90, (red,green,blue)
        assert max(blocked)<4, blocked
    if len(players)>1:
        gpu = ["--renderer", "gpu", "--photo", "4"]
        assert max(center("opaque", *gpu, "--demo")) < 3
        assert max(center("single", *gpu, "--photo-bounces", "1", "--intro")) < 3
        twice = center("double", *gpu, "--photo-bounces", "2", "--intro")
        assert twice[0] > 170 and twice[0] > max(twice[1:]) + 65, twice
        dim = center("dark", *gpu, "--photo-bounces", "2", "--intro", "--photo-ev", "-3")
        assert dim[0] < twice[0]-40, (dim, twice)
        # A low-resolution interactive lattice must not limit the photo.
        lens = [*gpu, "--photo-bounces", "3", "--photo-focus", "1", "--photo-aperture", "0.03"]
        center("small", *lens, "--rays", "96")
        center("native", *lens, "--rays", "native")
        assert (root / "native.png").read_bytes() == (root / "small.png").read_bytes()
        expanded = root / "expanded.png"
        direct = root / "direct.png"
        run(*mirror, *lens, "--photo-width", "640", "--capture", expanded)
        run(*mirror, *lens, "--width", "640", "--height", "360", "--capture", direct)
        with Image.open(expanded) as shot:
            assert shot.size == (640, 360)
        assert direct.read_bytes() == expanded.read_bytes()
        # Keep the red probe below the highlight desaturation shoulder.
        field = ["--lod", "0", "--fx", "2", "--photo-ev", "-2"]
        baked = center("field", *gpu, *field)
        cpu = center("field-cpu", "--photo", "4", *field)
        print("Irradiance", cpu, baked)
        assert baked[0] > 150 and max(baked[1:]) < 8, baked
        assert max(abs(a-b) for a,b in zip(cpu,baked))<=4, (cpu,baked)
    previous = root / "reflection.png"
    data = previous.read_bytes()
    for flags in (["--photo", "3", "--capture", previous], ["--photo", "1"],
                  ["--photo", "257", "--capture", root / "bad.png"],
                  ["--photo-bounces", "0"], ["--photo-bounces", "9"],
                  ["--photo-bounces", "1", "--renderer", "software"], ["--photo-ev", "nan"],
                  ["--photo-width", "159"], ["--photo-width", "3841"],
                  ["--photo-width", "640", "--renderer", "software"],
                  ["--photo-focus", "-1"], ["--photo-aperture", "inf"]):
        assert subprocess.run([*mirror, *flags], env=env, timeout=20).returncode != 0
    assert previous.read_bytes() == data and not (root / "bad.png").exists()
