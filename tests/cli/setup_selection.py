"""Verify a user-selected subset with both the actual game launcher and command-line maintenance."""
import json
import subprocess


def exercise(sample, root, node, compile_host, host, invoke, window):
    """Register two titles, check component transitions and validate the on-disk public launcher."""
    sample.mkdir()
    launcher = compile_host(sample / "arcade", "linux", "arcade")
    program = host(sample, titles=launcher)
    folder = sample / "Tenon"
    for task in ("install", "maintain"):
        with window(program) as url:
            subprocess.run([node, root / "tests/portable/setup_titles.mjs", url, folder, task],
                           check=True, timeout=120)
        with window(folder / "Tenon-Games") as url:
            subprocess.run([node, root / "tests/portable/setup_subset.mjs", url, task],
                           check=True, timeout=50)
    receipt = folder / ".tenon-install.json"
    data = receipt.read_bytes()
    for flags in (["--verify", folder, "--titles", "flux"],
                  ["--add", folder, "--components", "game:flux"],
                  ["--remove", folder, "--components", "game:meridian"]):
        invoke(program, *flags, status=1)
        assert receipt.read_bytes() == data
    invoke(program, "--add", folder, "--components", "games")
    assert "omitted" not in json.loads(receipt.read_bytes())
    other = sample / "Single"
    invoke(program, "--install", other, "--titles", "lantern", "--engine", "skip")
    assert sorted(p.name for p in (other / "Games").iterdir()) == ["Night Quay"]
    invoke(program, "--add", other, "--components", "game:meridian")
    invoke(program, "--remove", other, "--components", "game:lantern")
    assert (other / "Games/Meridian/game").is_file()
    assert not (other / "Games/Night Quay/game").exists()
    info = json.loads(invoke(program, "--verify", other))
    assert info["selected"].get("game:meridian") and not info["selected"].get("game:lantern")
    print("Selection, single title and complete-library expansion verified")
