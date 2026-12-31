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
    parser.add_argument("project", type=Path, nargs="?")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--projects", type=Path, help="Browse and create games in this workspace")
    parser.add_argument("--desktop", action="store_true", help="Open a project browser for ~/Tenon Projects")
    parser.add_argument("--no-open", action="store_true", help="Print the --desktop URL without opening a browser")
    parser.add_argument("--lang", choices=("zh", "en"), default="zh", help="Project browser and editor language")
    args = parser.parse_args()
    if args.project and (args.projects or args.desktop):
        parser.error("choose a project or a workspace")
    if args.no_open and not args.desktop:
        parser.error("--no-open requires --desktop")
    args.project = args.project or Path.cwd()
    if not 0 <= args.port <= 65535:
        parser.error("expected port 0..65535")
    if args.projects or args.desktop:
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
