"""Check representative milestones from the public replays in the installed native games."""
import json
from pathlib import Path, PureWindowsPath
import re
import tempfile

from payload import GAMES

OUTCOMES = {
    "lantern": (600, r"7/7 beacons .*time 312"),
    "meridian": (840, r"3/3 seals .*solved"),
    "crossing": (1440, r"won .*6/6 .*enemies 6/6"),
    "voyage": (1440, r"won .*5/5"),
    "counterform": (720, r"3/3 poses .*12 moves"),
    "flux": (840, r"9/9 drones .*clock 711 .*hull 6 .*hits 36 .*peak 3 .*blocks 1 .*dodges 3"),
    "relay": (840, r"9/9 hoops .*race 673 .*transfers 2 .*in air 2"),
    "duet": (240, r"2 players .*240 ack .*1 linked .*0 error"),
    "cloister": (1440, r"1440 ticks .*visits 5 .*warm 4"),
    "beacon": (600, r"600 ticks .*23 steps .*8 waypoints"),
    "motion": (300, r"300 ticks .*Idle"),
    "optics": (360, r"360 ticks .*lens 2"),
    "showcase": (1620, r"1620 ticks .*9 / 9"),
}

PERSONAL_BESTS = {"meridian": 519, "counterform": 12, "crossing": 1618, "voyage": 485, "relay": 673, "flux": 711, "lantern": 312}


def finish(folder, profiles, out, wine, name, run):
    """Play from a separate user directory, as the launcher does with localized account names."""
    game = folder / "Games" / GAMES[name]
    local = profiles / "Tenon/Games" / name
    local.mkdir(parents=True)
    ticks, pattern = OUTCOMES[name]
    command = [wine, game / "game.exe"] if wine else [game / "game"]
    frame = out / (name + "-linux.png")
    result = run(*command, "--demo", "--renderer", "software", "--headless", "--width", "320",
                 "--height", "180", "--rays", "320", "--fx", "1", "--ticks", str(ticks), "--stride",
                 "120", "--no-audio", "--save-dir", ".", "--capture", "end.png", cwd=local)
    if not re.search(pattern, result):
        raise ValueError(result)
    if name in PERSONAL_BESTS:
        slot = "night-quay" if name == "lantern" else name
        value = json.loads((local / (slot + ".json")).read_bytes())
        if value != {"version": 1, "data": {"best": PERSONAL_BESTS[name]}}:
            raise ValueError(f"{name} score {value!r}")
    capture = local / "end.png"
    if not capture.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError(f"Missing {name} capture")
    if wine:
        if capture.read_bytes() != frame.read_bytes():
            raise ValueError(f"{name} differs on Windows")
        frame = out / (name + "-windows.png")
    capture.replace(frame)
    print(result.strip())


def verify_games(folder, out, wine, run, window):
    """Compare all native games, then show the actual saved results in the library."""
    if OUTCOMES.keys() != GAMES.keys():
        raise ValueError("Missing native game coverage")
    with tempfile.TemporaryDirectory(prefix="玩家 01 ", dir=out) as tmp:
        profiles = Path(tmp).resolve()
        for name in GAMES:
            finish(folder, profiles, out, wine, name, run)
        if wine:
            app = [wine, folder / "Tenon-Games.exe"]
            window(app, "setup_library.mjs", "windows", out, "--records",
                   TENON_GAME_HOME="Z:" + str(PureWindowsPath(profiles / "Tenon/Games")))
        else:
            window(folder / "Tenon-Games", "setup_library.mjs", "linux", out, "--records",
                   XDG_DATA_HOME=str(profiles), TENON_GAME_HOME="")
