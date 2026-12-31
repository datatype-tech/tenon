"""Use the same Vulkan guide recorder in an exported Windows executable."""
import os
from pathlib import Path
import re
import shutil

import interpolation
import live_archive
import shared_module

HERE = Path(__file__).resolve().parents[2]
KEY = "TENON_LIVE_NGX_WINDOWS"


def module(root, run, include):
    """Generate a tiny import library for the Vulkan loader provided by Wine."""
    tools = HERE / "tests/native/sdk"
    source = tools / "transport.c"
    files = [source, tools / "record_frame.h"]
    symbols = sorted(set(re.findall(r"\b(vk[A-Z]\w*)\(", "\n".join(p.read_text() for p in files))))
    exports = root / "vulkan.def"
    exports.write_text("LIBRARY vulkan-1.dll\nEXPORTS\n" + "\n".join(symbols) + "\n")
    run(root, "x86_64-w64-mingw32-dlltool", "--input-def", exports, "--output-lib", "vulkan.a")
    dll = root / "tenon_ngx.dll"
    run(root, "x86_64-w64-mingw32-gcc", "-std=gnu17", "-Wall", "-Wextra", "-Werror", "-O2",
        "-I", HERE / "native", "-isystem", include, "-shared", source, "vulkan.a", "-o", dll)
    return dll


def exercise(root, run, cli, include, reconfigure):
    wine = os.environ.get("TENON_WINE") or shutil.which("wine") or "/usr/lib/wine/wine64"
    if not shutil.which(wine) or not shutil.which("xvfb-run"):
        return
    fixture = module(root, run, include)
    run(root, cli, "package", "Island", "--target", "windows", "-o", "Win", **{KEY: str(fixture)})
    assert (root / "Win/tenon_ngx.dll").read_bytes() == fixture.read_bytes()
    assert not (root / "Win/.tenon-ngx.sha256").exists()
    game = root / "Win/game.exe"
    prefix = os.environ.get("WINEPREFIX") or str(root / "wine")
    dest = root / "WinFrames"
    dest.mkdir()
    command = ("xvfb-run", "-a", "-s", "-noreset -screen 0 1024x768x24", wine, game,
               "--width", "193", "--height", "121", "--no-audio", "--demo", "--ticks", "5",
               "--stride", "1", "--dlss", "quality", "--dlss-rr", "on", "--frame-generation", "6x",
               "--present", "vulkan", "--reflex", "off", "--trace", "log.json", "--capture", "final.png")
    shared_module.exercise(root, run, "Win", command[:command.index(game)], WINEDEBUG="-all", WINEPREFIX=prefix)
    output = run(dest, *command, "--frames-zip", "shots.zip", WINEDEBUG="-all", WINEPREFIX=prefix)
    live_archive.slots(dest, output, 5)
    interpolation.pause(root / "WinPause", run, command[:command.index("--frame-generation")],
                        "6x", WINEDEBUG="-all", WINEPREFIX=prefix)
    assert "Freight | 5 ticks" in output and output.count("presented intermediate") == 15, output
    rows = interpolation.results(dest)
    assert [row["generated"] for row in rows] == [0, 5, 5, 0, 5]
    assert rows[-1]["totalGenerated"] == 15
    for index, row in enumerate(rows):
        assert row["presentation"] == "vulkan" and row["reflex"] == "off"
        interpolation.composition(dest / f"presentation-{index:03d}.bin", index in (0, 3))
        interpolation.slide(interpolation.Guide(dest / f"guide-{index:03d}.bin"))
    reconfigure(root / "WinSwitch", wine, game, WINEDEBUG="-all", WINEPREFIX=prefix)
    print("Windows Vulkan client recorded", len(rows), "real frames", flush=True)
