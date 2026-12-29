"""Move the packages, then join a single server from the shipped clients."""
from contextlib import ExitStack
from pathlib import Path
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time

here = Path(__file__).resolve()
source = here.parents[2]
sys.path.insert(0, str(source / "editor/network"))
from serve import Server

app = Path(sys.argv[1]).resolve()
arm64 = sys.argv[2:] == ["linux-arm64"]


def process(stack, *cmd):
    p = subprocess.Popen(cmd, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                         env=env, text=True, start_new_session=True)
    def stop():
        if p.poll() is None:
            os.killpg(p.pid, 15)
        p.wait(timeout=10)
    stack.callback(stop)
    return p


def ready(proc, server):
    end = time.monotonic() + 35
    while time.monotonic() < end and proc.poll() is None:
        with server.rooms.lock:
            if any(p.seq > 1 for p in server.rooms.groups.get("yard", {}).values()):
                return
        time.sleep(.02)
    raise AssertionError(proc.stdout.read() if proc.poll() is not None else "no join")


def verify(name, process):
    output, _ = process.communicate(timeout=135)
    print(name, output, flush=True)
    assert not process.returncode, process.returncode
    entry = re.search(r"playing \| (\d+) players \| (\d+) ack \| 1 linked \| 0 error", output)
    assert entry and int(entry.group(1)) >= 2 and int(entry.group(2)) >= 3, output


def exercise(stack, server, release):
    browser = not arm64 and shutil.which("node") and shutil.which(env.get("CHROME", "google-chrome"))
    if browser:
        preview = process(stack, sys.executable, "-B", source / "portable/serve.py",
                          release / "web", "--port", "0")
        url = preview.stdout.readline().strip().split()[-1]
        server.origins = frozenset([url.rstrip("/")])
    thread = threading.Thread(target=server.serve_forever, args=(.02,), daemon=True)
    thread.start()
    stack.callback(server.shutdown)
    clients = {}
    # The room advances on wall time. A fast GPU or a retained CPU scene
    # can finish an unpaced replay before its avatar reaches the second dock.
    args = ["--demo", "--no-audio", "--renderer", "software", "--fx", "0", "--headless",
            "--width", "224", "--height", "126", "--rays", "128", "--ticks", "180", "--stride", "15", "--realtime"]
    if arm64:
        # Pace real HTTP input at game speed and still render the final frame.
        args = ["--demo", "--no-audio", "--renderer", "software", "--fx", "0", "--headless",
                "--width", "224", "--height", "126", "--rays", "128", "--ticks", "120", "--stride", "120", "--realtime"]
        cmd = [sys.executable, "-B", source / "portable/arm64.py", release / "linux-arm64/game"]
        for name in ("arm64", "peer"):
            clients[name] = process(stack, *cmd, *args)
        for name, client in clients.items():
            verify(name, client)
        return
    if browser:
        clients["web"] = process(stack, "node", here.with_suffix(".mjs"), url)
        ready(clients["web"], server)
    wine = shutil.which("wine") or "/usr/lib/wine/wine64"
    if Path(wine).is_file() and shutil.which("xvfb-run"):
        clients["windows"] = process(stack, "xvfb-run", "-a", wine, release / "windows/game.exe", *args)
    if not clients:
        clients["peer"] = process(stack, release / "linux-live/game", *args)
    clients["linux"] = process(stack, release / "linux-live/game", *args)
    for name, client in clients.items():
        verify(name, client)


with tempfile.TemporaryDirectory(prefix="tenon-network-") as tmp, Server(("127.0.0.1", 0), []) as server:
    root = Path(tmp)
    env = dict(os.environ, TENON_SOFTWARE_THREADS="1", WINEDEBUG="-all")
    env.setdefault("WINEPREFIX", str(root / "wine"))
    game = root / "Yard"
    subprocess.run([app, "init", game, "--template", "coop"], check=True, cwd=root)
    path = game / "game.bid"
    path.write_text(path.read_text().replace(":27810/room", f":{server.server_port}/room"))
    for kind in (["linux-arm64"] if arm64 else ["web", "windows", "linux-live"]):
        subprocess.run([app, "build", game, "--release", "--target", kind], check=True, cwd=root)
    release = (game / "build").rename(root / "Signal Yard")
    shutil.rmtree(game)
    with ExitStack() as stack:
        exercise(stack, server, release)
