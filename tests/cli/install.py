"""The installed tree must resolve native libraries next to the moved executable."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

cmake, build, bid = sys.argv[1:4]
env = os.environ.copy()
for key in ("DISPLAY", "WAYLAND_DISPLAY", "LD_LIBRARY_PATH"):
    env.pop(key, None)
env.update(VK_DRIVER_FILES="/nonexistent-tenon-icd", SDL_VIDEODRIVER="invalid")

with tempfile.TemporaryDirectory(prefix="tenon-install-") as folder:
    base = Path(folder)
    dest = base / "stage"
    subprocess.run([cmake, "--install", build, "--prefix", dest], check=True, env=env)
    runtime = dest.rename(base / "Tenon runtime")
    exe = runtime / "bin/tenon"
    for binary in (exe, runtime / "lib/libtenon_native.so"):
        args = ["readelf", "-d", binary]
        dynamic = subprocess.check_output(args, text=True, env=env)
        assert "$ORIGIN" in dynamic and str(build) not in dynamic, dynamic
    assert (runtime / "lib/libphonon.so").is_file()
    deps = subprocess.check_output(["ldd", exe], text=True, env=env)
    for name in ("libtenon_native.so", "libembree4.so.4", "libtbb.so.12", "libphonon.so"):
        match = next(row for row in deps.splitlines() if name + " =>" in row)
        assert Path(match.split("=> ", 1)[1].split(" (0x")[0]).resolve() == runtime / "lib" / name, deps
    scene = runtime / "share/tenon/samples/levels/Courtyard.tnm"
    subprocess.run([exe, "--headless", "--backend", "cpu", "--scene", scene,
                    "--width", "96", "--height", "54", "--spp", "1", "-o", "view.png"],
                   check=True, env=env, cwd=folder)
    assert (base / "view.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
    launcher = runtime / "bin/ember-crossing"
    subprocess.run([launcher, "--headless", "--backend", "cpu", "--demo", "--width",  "96",
                    "--height", "54", "--frames", "2", "-o", "game.png"], check=True, cwd=folder, env=env)
    assert (base / "game.png").read_bytes().startswith(b"\x89PNG")
    assert (base / "game.png").read_bytes() != (base / "view.png").read_bytes()
    modules = runtime / "share/tenon"
    subprocess.run([bid, "run", "--root", modules, "--link", runtime / "lib/libtenon_native.so",
                    modules / "main.bid", "--", "--backend", "cpu", "--scene", scene,
                    "--width", "96", "--height", "54", "--spp", "1", "-o", "bid.png"],
                   check=True, env=env, cwd=folder)
    assert (base / "bid.png").read_bytes() == (base / "view.png").read_bytes()
    project = base / "New project"
    game = base / "Independent"
    env["BID"] = bid
    subprocess.run([exe, "init", project, "--template", "crossing"], check=True, cwd=base, env=env)
    subprocess.run([exe, "package", project, "-o", game], check=True, cwd=base, env=env)
    project.rename(base / "Source moved")
    runtime.rename(base / "SDK moved")
    env.pop("TENON_ASSETS", None)
    env["PATH"] = "/no/tools"
    log = subprocess.check_output([game / "bin/game", "--headless", "--demo", "--intro",
                                   "--backend", "cpu", "--width", "96", "--height", "54",
                                   "--audio-out", "mix.wav", "-o", "end.png"], text=True, cwd=base, env=env)
    assert "won" in log and "1440 ticks" in log and (base / "mix.wav").stat().st_size > 4_600_000
    assert not list(game.rglob("*.bid"))
    assert (base / "end.png").read_bytes().startswith(b"\x89PNG")
