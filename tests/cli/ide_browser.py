"""Run the editor's actual browser client against a disposable project."""
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile

from common import EXE
from ide_host import live


def browser():
    node, chrome, mode = sys.argv[2:]
    driver = Path(__file__).resolve().parents[1] / "portable/ide.mjs"
    with tempfile.TemporaryDirectory(prefix="tenon-ide-") as folder:
        project = Path(folder) / "Garden"
        subprocess.run([EXE, "init", project, "--template", "meridian"], check=True, timeout=60)
        original = {p: p.read_bytes() for p in project.rglob("*") if p.is_file()}
        import_tree = Path(folder) / "Sculpture"
        if mode == "browser":
            shutil.copytree(project / "assets/marble_bust_01", import_tree)
        with live("editor", project) as request:
            env = os.environ.copy()
            env.setdefault("CHROME", chrome)
            subprocess.run([node, driver, request.url, mode, import_tree, project], check=True, timeout=440, env=env)
        for path, expected in original.items():
            assert path.read_bytes() == expected, path


if __name__ == "__main__":
    browser()
