"""Install and exercise both desktop releases from a fresh directory on Linux."""
import argparse
import contextlib
import json
import os
from pathlib import Path, PureWindowsPath
import re
import selectors
import signal
import subprocess
import sys
from urllib.request import urlopen

from fixtures import preserved, workspace
from outcomes import verify_games
from payload import ROOT, VERSION

sys.path.insert(0, str(ROOT / "tools/preview"))
from downloads import release  # noqa: E402
from digests import sha256_file  # noqa: E402

def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(*args, **options):
    return subprocess.check_output(args, text=True, timeout=240, **options)


@contextlib.contextmanager
def local(*args, **settings):
    """Read one loopback URL with a deadline and always close the local process."""
    with subprocess.Popen(args, stdout=subprocess.PIPE, text=True, start_new_session=True,
                          env={**os.environ, **settings}) as child:
        try:
            with selectors.DefaultSelector() as ready:
                ready.register(child.stdout, selectors.EVENT_READ)
                require(ready.select(30), "Local window timed out")
            line = child.stdout.readline().strip()
            require(line and line.split()[-1].startswith("http://127.0.0.1:"), line)
            yield line.split()[-1], child
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    child.kill()
            with contextlib.suppress(ProcessLookupError):
                os.killpg(child.pid, signal.SIGTERM)


def window(app, script, target, out, *args, **settings):
    command = app if isinstance(app, list) else [app]
    with local(*command, "--no-browser", "--lang", "zh", **settings) as (url, process):
        output = run("node", ROOT / "tests/portable" / script, url, target, out, *args).strip()
        print(output)
        require(process.wait(timeout=10) == 0, "Setup exited abnormally")
        if "--sdk" in args:
            peer = re.search(r"Workspace opened (http://127[.]0[.]0[.]1:[0-9]+/)", output)
            require(peer, "Missing project window")
            with urlopen(peer[1] + "projects", timeout=10) as resource:
                require(json.load(resource)["desktop"], "Workspace stopped with the installer")


def audit(command, folder, path, groups):
    """Compare the receipt with every extracted file and invoke the built-in verifier."""
    state = json.loads(run(*command, "--verify", path))
    files = json.loads((folder / ".tenon-install.json").read_bytes())["files"]
    require(state["phase"] == "verified" and state["checked"] == len(files), state)
    require({f["group"] for f in files} == set(groups), "Unexpected installed components")
    for item in files:
        asset = folder / item["path"]
        require(asset.stat().st_size == item["bytes"], asset)
        require(sha256_file(asset).hexdigest() == item["sha256"], asset)
    print("Verified", len(files), "files in", sorted(groups))


def check_sdk(app, folder, scratch, editor, out):
    sdk, bid = folder / "tenon", folder / "Bid/bin/bid"
    require(run(sdk, "--version").strip() == "Tenon " + VERSION, "Wrong SDK")
    require(run(bid, "--version").startswith("bid 0.5.0 "), "Wrong compiler")
    require(json.loads(run(app, "--inspect",
                           env=dict(os.environ, BID=str(bid))))["compatible"], "Bundled Bid not detected")
    window(app, "setup_detected.mjs", scratch, out, BID=str(bid))
    print(run(sdk, "doctor", "--target", "linux").strip())
    project = scratch / "First Light"
    run(sdk, "init", project, "--template", "starter")
    run(sdk, "check", project)
    run(sdk, "build", project, "--release")
    run(project / "build/game", "--demo", "--headless", "--no-audio", "--quality", "live", "--width",
        "192", "--height", "108", "--frames", "8", "--backend", "cpu", "-o", out / "starter.png")
    require((out / "starter.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), "Invalid render")
    with local(folder / "Editor/TenonEditor-linux-x64", "--no-open", "--port", "0") as (url, _):
        for asset in ("index.html", "motion.json", "game/viewport.wasm", "game/host.js", "Meridian.zip"):
            with urlopen(url + asset, timeout=10) as response:
                require(response.read() == (editor / asset).read_bytes(), asset)
    with local(folder / "Tenon-Projects", "--no-open", "--lang", "en") as (url, _):
        with urlopen(url + "projects", timeout=10) as resource:
            require(json.load(resource)["language"] == "en", "Workspace language mismatch")
    print(run(sys.executable, "-B", ROOT / "tests/cli/workspace.py", sdk, "node", os.environ["CHROME"],
              env=dict(os.environ, TENON_EDITOR_SHOTS=str(out))).strip())
    print("Installed compiler, starter build, offline render, local projects and desktop editor OK")


def games(folder, out, wine=None):
    verify_games(folder, out, wine, run, window)


def exercise_repair(command, folder, path, out, gui=False):
    """Damage two packaged files in a private test installation before running the original programs."""
    raw = (folder / ".tenon-install.json").read_bytes()
    files = json.loads(raw)["files"]
    extra = folder / "Personal project.txt"
    extra.write_text("preserve")
    (folder / files[0]["path"]).write_text("my version")
    (folder / files[-1]["path"]).unlink()
    if gui:
        window(command[0], "setup_verify.mjs", folder, out, "--repair")
    else:
        report = json.loads(run(*command, "--repair", path))
        require(report["phase"] == "repaired" and report["repaired"] == 2, report)
    backup, = folder.glob("Tenon-Recovery-*")
    require((backup / files[0]["path"]).read_text() == "my version", "Missing original")
    require(extra.read_text() == "preserve", "Changed an unrelated file")
    require((folder / ".tenon-install.json").read_bytes() == raw, "Receipt changed")
    audit(command, folder, path, {entry["group"] for entry in files})


def exercise_uninstall(command, folder, path, out, gui=False):
    """Finish a private acceptance run by uninstalling and checking retained files."""
    with preserved(folder) as count:
        if gui:
            window(command[0], "setup_verify.mjs", folder, out, "--uninstall")
        else:
            state = json.loads(run(*command, "--uninstall", path))
            require(state["removed"] == count and state["phase"] == "uninstalled" and not state.get("backup"), state)


def smoke(dist, out, wine):
    packages = {label: program for label, program, _ in release(dist / "packages")}
    app = packages["Linux"]
    out.mkdir(parents=True)
    with workspace(out, "setup") as scratch:
        folder = scratch / "安装 测试/Tenon"
        window(app, "setup.mjs", scratch, out, "--sdk")
        audit([app], folder, folder, ("engine", "editor", "bid", "games"))
        window(app, "setup_verify.mjs", folder, out)
        exercise_repair([app], folder, folder, out, gui=True)
        check_sdk(app, folder, scratch, dist / "editor", out)
        games(folder, out)
        exercise_uninstall([app], folder, folder, out, gui=True)
    with workspace(out, "extension") as scratch:
        folder = scratch / "Tenon"
        run(app, "--install", folder, "--engine", "skip", "--games=false")
        audit([app], folder, folder, ("editor",))
        window(app, "setup_verify.mjs", folder, out, "--add")
        audit([app], folder, folder, ("engine", "editor", "bid", "games"))
    if wine:
        with workspace(out, "wine") as scratch:
            folder = scratch / "安装 测试/Tenon"
            folder.mkdir(parents=True)
            path = "Z:" + str(PureWindowsPath(folder))
            command = [wine, packages["Windows"]]
            window(command, "setup_windows.mjs", path, out, "--wine-fixture")
            audit(command, folder, path, ("editor", "games"))
            exercise_repair(command, folder, path, out)
            games(folder, out, wine)
            exercise_uninstall(command, folder, path, out)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("distribution", type=Path, help="Output of tools/setup/release.py")
    parser.add_argument("screenshots", type=Path, help="New folder to keep the verified captures")
    parser.add_argument("--wine", type=Path, help="Also install and play with Wine x64 under Xvfb")
    args = parser.parse_args()
    smoke(args.distribution.resolve(), args.screenshots.resolve(), args.wine.resolve() if args.wine else None)
