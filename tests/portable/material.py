"""Verify texCoord override and mask visibility in both portable renderers."""
import copy
from io import BytesIO
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"cli"))
from cutout import glb, layers
from textures import textured
from anisotropy import stripes
from PIL import Image, ImageChops, ImageStat


def run(*args):
    subprocess.run(args, check=True, env=env, timeout=120)


def check(path):
    with Image.open(path) as source:
        image = source.convert("RGB")
        # Red emission on white base, green on green. Rear magenta panel
        # must be visible in both cutouts, including the 180/255 alpha one.
        a,b,c,d = (image.getpixel((x,y)) for y in (106,150) for x in (138,182))
        print(path.name, a,b,c,d)
        assert a[0]>a[1]+15 and a[1]>40 and a[2]>40, a
        assert b[1]>105 and b[0]<10 and b[2]<10, b
        for value in (c,d):
            assert value[0]>60 and value[1]<10 and value[2]>60, value


def transforms():
    """Observe two mip levels of one rectangular sRGB texture in the same shot."""
    doc, data = textured(nearest=False)
    doc["extensionsUsed"].append("KHR_texture_transform")
    image = Image.new("RGB",(128,16))
    image.putdata([(255,0,0) if x%2 else (0,0,255) for x in range(128*16)])
    png = BytesIO()
    image.save(png,"PNG")
    doc["bufferViews"].append({"buffer":0,"byteOffset":len(data),"byteLength":png.tell()})
    doc["images"] = [{"bufferView":3,"mimeType":"image/png"}]
    data += png.getvalue()
    doc["buffers"][0]["byteLength"] = len(data)
    doc["meshes"].append(copy.deepcopy(doc["meshes"][0]))
    doc["meshes"][1]["primitives"][0]["material"] = 1
    doc["nodes"][1].update(mesh=1, translation=[-.5,0,0])
    doc["scenes"][0]["nodes"].append(1)
    doc["materials"] = []
    for scale in [[6.1,-6.4],[.25,2]]:
        transform = {"offset":[.13,-.2],"rotation":.31,"scale":scale}
        texture = {"index":0,"extensions":{"KHR_texture_transform":transform}}
        doc["materials"].append({"pbrMetallicRoughness":{"baseColorTexture":texture}})
    return glb(doc,data)


def filtering(project, root, cli):
    (project/"assets/layers.glb").write_bytes(transforms())
    run(cli, "build", project, "--target", "linux-live", "--release")
    game = project/"build/linux-live/game"
    modes = ["software", "gpu"] if env.get("TENON_TEST_RENDERER")=="gpu" else ["software"]
    for mode in modes:
        for fx in ("0","2"):
            path = root/f"filter-{mode}-{fx}.png"
            run(game,"--ticks","1","--width","256","--height","256","--headless","--no-audio",
                "--renderer", mode, "--view","albedo","--fx",fx,"--capture",path)
            with Image.open(path) as src:
                image = src.convert("RGB")
            details = ImageStat.Stat(image.crop((68,100,124,156)))
            fine = ImageStat.Stat(image.crop((132,100,188,156)))
            print(mode,fx,details.stddev,fine.stddev,fine.mean,flush=True)
            assert details.stddev[0]>30 and fine.stddev[0]<1
            assert 176<fine.mean[0]<184 and 176<fine.mean[2]<184
            if mode=="software":
                reference = image
            else:
                diff = ImageChops.difference(image,reference)
                assert max(ImageStat.Stat(diff).mean)<.2
    if shutil.which("node") and shutil.which(os.getenv("CHROME", "google-chrome")):
        run(cli,"build",project,"--target","web","--release")
        for mode in modes:
            env["TENON_TEST_RENDERER"] = mode
            run("node",Path(__file__).with_name("browser.mjs"),project/"build/web","transforms")


def slope(project,root,cli):
    (project/"assets/layers.glb").write_bytes(stripes())
    run(cli, "build", project, "--target", "linux-live", "--release")
    game = project/"build/linux-live/game"
    base = [game,"--ticks","1","--width","256","--height","256","--headless","--no-audio"]
    modes = ["software","gpu"] if env.get("TENON_TEST_RENDERER")=="gpu" else ["software"]
    for value in ("0","-1","3","32"):
        assert subprocess.run([*base,"--anisotropy",value],env=env,timeout=20,
                              capture_output=True).returncode != 0
    for mode in modes:
        for view in ["albedo","normal"]:
            for taps in ["1","8"]:
                path = root/f"{mode}-{view}-{taps}.png"
                run(*base,"--renderer",mode,"--view",view,"--anisotropy",taps,"--capture",path)
                with Image.open(path) as src:
                    samples = ImageStat.Stat(src.convert("RGB").crop((72,122,184,134)))
                if view=="albedo":
                    assert samples.stddev[1]<1 and 176<samples.mean[1]<184
                if taps=="1":
                    assert samples.stddev[0]<1
                else:
                    assert samples.stddev[0]>(120 if view=="albedo" else 40)
    if shutil.which("node") and shutil.which(os.getenv("CHROME","google-chrome")):
        run(cli,"build",project,"--target","web","--release")
        for mode in modes:
            env["TENON_TEST_RENDERER"] = mode
            run("node",Path(__file__).with_name("browser.mjs"),project/"build/web","stripes")


def create(folder, player):
    project = folder/"Layers"
    run(player, "init", project)
    shutil.copyfile(Path(__file__).with_suffix(".bid"), project/"game.bid")
    (project/"assets").mkdir()
    (project/"assets/layers.glb").write_bytes(glb(*layers()))
    return project


env = dict(os.environ, SDL_VIDEODRIVER="x11", LIBGL_ALWAYS_SOFTWARE="1", SDL_AUDIODRIVER="dummy")
if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="tenon-layers-") as d:
        root = Path(d)
        project = create(root, sys.argv[1])
        run(sys.argv[1], "build", project, "--target", "linux-live", "--release")
        args = [project/"build/linux-live/game", "--ticks", "1", "--no-audio",
                "--width", "256", "--height", "256"]
        run(*args, "--headless", "--capture", root/"software.png")
        check(root/"software.png")
        if env.get("TENON_TEST_RENDERER")=="gpu" and shutil.which("xvfb-run"):
            for fx in ("0", "2"):
                path = root/f"gl{fx}.png"
                run("xvfb-run","-a",*args,"--renderer","gpu","--fx",fx,"--capture",path)
                check(path)
        filtering(project,root,sys.argv[1])
        slope(project,root,sys.argv[1])
