"""Entry point used by tenon editor and tenon edit PROJECT."""
import argparse
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "publish"))
import serve  # noqa: E402


def main():
    parser = argparse.ArgumentParser(prog="tenon editor", description="Open a Tenon project in the local game editor")
    parser.add_argument("engine", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("project", type=Path, nargs="?", default=Path.cwd())
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--projects", type=Path, help="Browse and create games in this workspace")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("expected port 0..65535")
    if args.projects:
        from ide.hub import launch
        launch(args)
    else:
        serve.run(args, editor=True)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(f"Tenon: {error}")
