"""Reproduce Night Quay from the public project archive and exercise the game without a GPU."""
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import lesson

ROOT = Path(__file__).resolve().parents[2]


def rejected(folder):
    """A stale or incomplete project should stop staging before it replaces the site."""
    try:
        lesson.validate(folder)
    except ValueError:
        return
    raise AssertionError("Accepted an invalid example archive")


def check(folder, bid):
    published, replay = folder / "published", folder / "replay"
    published.mkdir()
    replay.mkdir()
    for dest in (published, replay):
        lesson.source_archive(lesson.SOURCE, dest)
        lesson.validate(dest)
    name = lesson.ARCHIVE
    assert (published / name).read_bytes() == (replay / name).read_bytes()
    (replay / name).write_bytes(b"stale")
    rejected(replay)

    project = folder / "Night Quay"
    with ZipFile(published / name) as archive:
        assert archive.namelist() == list(lesson.FILES)
        assert archive.testzip() is None
        archive.extractall(project)
    (project / ".tenon").mkdir()
    (project / ".tenon/sdk").symlink_to(ROOT, target_is_directory=True)
    source = project / "game.bid"
    lines = source.read_text().splitlines()
    number = next(i for i, line in enumerate(lines, 1) if 'trace.mark("lantern"' in line)
    assert f'"game.bid",{number},' in lines[number - 1]
    subprocess.run([bid, "run", "-O2", "--root", project, ROOT / "tests/portable/lantern.bid"], check=True)
    source.write_text("// local edit\n")
    shutil.rmtree(replay)
    replay.mkdir()
    lesson.source_archive(project, replay)
    rejected(replay)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="tenon-lesson-") as temp:
        check(Path(temp), sys.argv[1] if len(sys.argv) > 1 else "bid")
