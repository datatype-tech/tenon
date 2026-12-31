"""Isolate installer acceptance tests from the user's projects and menu."""
import contextlib
from hashlib import sha256
import json
import os
from pathlib import Path
import tempfile


@contextlib.contextmanager
def workspace(out, label):
    """Keep SDK state and browser projects out of the developer's profile."""
    with tempfile.TemporaryDirectory(prefix=label + "-", dir=out) as work:
        previous, old = Path.cwd(), os.environ.copy()
        scratch = Path(work)
        try:
            os.environ.update(HOME=work, XDG_CACHE_HOME=str(scratch / ".cache"), BID=str(scratch / "missing"),
                              XDG_DATA_HOME=str(scratch / ".local/share"),
                              SDL_AUDIODRIVER="dummy", TENON_SOFTWARE_THREADS="1")
            os.chdir(scratch)
            yield scratch
        finally:
            os.chdir(previous)
            os.environ.clear()
            os.environ.update(old)


@contextlib.contextmanager
def preserved(folder):
    """Seed a user project and check the uninstall scope against the original receipt."""
    user = folder / "User Project" / "Original.bid"
    user.parent.mkdir()
    user.write_text("Installer smoke test marker\n")
    snapshot = {f: sha256(f.read_bytes()).digest() for f in folder.glob("Tenon-Recovery-*/**/*") if f.is_file()}
    receipt = folder / ".tenon-install.json"
    items = json.loads(receipt.read_bytes())["files"]
    yield len(items)
    if receipt.exists() or any((folder / e["path"]).exists() for e in items):
        raise AssertionError("Files remain")
    if user.read_text() != "Installer smoke test marker\n":
        raise AssertionError("Missing project")
    if not snapshot or any(sha256(f.read_bytes()).digest() != raw for f, raw in snapshot.items()):
        raise AssertionError("Changed recovery")
