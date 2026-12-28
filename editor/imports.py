"""Preflight shared by check, run, build and package on every host."""
from pathlib import Path
import subprocess
import sys

from library.reimport import prepare


if __name__ == "__main__":
    try:
        app, root, mode = sys.argv[1:]
        prepare(Path(root).resolve(strict=True), Path(app).resolve(strict=True), check=mode == "check")
    except (OSError, ValueError, RecursionError, subprocess.SubprocessError) as error:
        sys.exit(f"Tenon imports: {error}")
