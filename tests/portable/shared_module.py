"""Test the explicit module path independently of the packaged sibling and launch directory."""
from pathlib import PureWindowsPath
import shutil

OPTION = "TENON_NGX_MODULE_PATH"
PROBE = ("--dlss-info", "--headless", "--width", "320", "--height", "180", "--no-audio", "--dlss", "quality")


def exercise(root, run, folder="With", prefix=(), **env):
    """Test an external adapter with Unicode in its name and reject invalid overrides."""
    windows = bool(prefix)
    directory = root / "共享 工具"
    directory.mkdir(exist_ok=True)
    local = root / folder / ("tenon_ngx.dll" if windows else "libtenon_ngx.so")
    external = directory / ("适配器" + local.suffix)
    shutil.copyfile(local, external)
    game = local.with_name("game.exe" if windows else "game")
    cwd = root / ("SharedWin" if windows else "SharedLinux")
    cwd.mkdir()

    def absolute(item):
        if windows:
            return str(PureWindowsPath("Z:/", *item.resolve().parts[1:]))
        return str(item.resolve())

    def probe(path, expect=0):
        return run(cwd, *prefix, game, *PROBE, **env, **{OPTION: path}, expect=expect)

    invalid = [local.name, absolute(directory / "missing"), absolute(directory)]
    if windows:
        invalid.extend([r"Z:adapter.dll", r"\tenon_ngx.dll"])
    else:
        invalid.append("/" + "a" * 4096)
    for path in invalid:
        probe(path, 77)
    local.rename(cwd / local.name)
    try:
        probe("", 77)
        output = probe(absolute(external))
        assert "TEST ONLY" in output and "160x90 -> 320x180" in output, output
    finally:
        (cwd / local.name).rename(local)
    assert not list(cwd.glob("*.bin"))
