"""Build a playable example and its editable Bid project from the same source files."""
from pathlib import Path
from html import escape
from zipfile import ZipFile, ZipInfo

import pictures
from catalog import GAMES
from digests import sha256_file

SOURCE = Path(__file__).resolve().parents[2] / "templates/lantern"
FILES = ("bid.mod", "game.bid", "main.bid", "quay.bid", "route.bid", "signs.bid", "tenon.assets", "assets/tenon.lantern.json")
GAME = next(game for game in GAMES if game.project == "lantern")
ARCHIVE = "Tenon-NightQuay-Project.zip"


def source_archive(folder, downloads):
    """Keep SDK links, caches and platform binaries out of the example."""
    archive = downloads / ARCHIVE
    with ZipFile(archive, "x") as output:
        for name in FILES:
            source = folder / name
            if source.is_symlink() or not source.is_file():
                raise ValueError(f"Invalid lesson source {name}")
            output.writestr(ZipInfo(name), source.read_bytes())
    digest = sha256_file(archive).hexdigest()
    with (downloads / (ARCHIVE + ".sha256")).open("x", encoding="ascii", newline="\n") as sidecar:
        sidecar.write(f"{digest}  {ARCHIVE}\n")


def build(projects, work):
    """Archive exactly the project that supplied the web and desktop players."""
    output = work / "lesson"
    output.mkdir()
    source_archive(projects / GAME.project, output)
    validate(output)


def validate(folder):
    """Compare every source with the checked-out lesson before linking the download."""
    archive = folder / ARCHIVE
    expected = f"{sha256_file(archive).hexdigest()}  {ARCHIVE}\n"
    if (folder / (ARCHIVE + ".sha256")).read_text(encoding="ascii") != expected:
        raise ValueError("Incorrect Night Quay project checksum")
    with ZipFile(archive) as project:
        if project.namelist() != list(FILES):
            raise ValueError("Unexpected Night Quay project files")
        for name in FILES:
            if project.read(name) != (SOURCE / name).read_bytes():
                raise ValueError(f"Outdated lesson file {name}")


def panel(english, t, covers=None, sizes=None):
    """Show the game once, with its source and editor beside the playable download."""
    play = GAME.link(english)
    title = t(GAME.title, GAME.name)
    project = "/downloads/" + ARCHIVE
    cover = pictures.image(GAME.image, covers, sizes="(max-width: 760px) 94vw, clamp(270px, 28vw, 512px)")
    tip = t("用 A、D 移动，按空格跳跃，依次点亮七盏港灯。打开编辑器，调整灯的顺序和高度，试跑自己的路线。",
            "Move with A and D. Jump with Space to light seven beacons. Change their order and height in the editor, then try your own route.")
    return f"""    <section class="rail workshop" id="lantern" aria-labelledby="quay-title">
      <a href="{play}" class="demo-cover" aria-label="{t('试玩', 'Play')} {title}">
        {cover}
      </a>
      <div>
        <p class="eyebrow">{t('可编辑示例', 'EDITABLE SAMPLE')} &nbsp; / &nbsp; BID</p>
        <h2 id="quay-title">{title}</h2>
        <p class="brief">{tip}</p>
        <div class="lesson-links">
          <a class="action" href="{play}">{t('试玩示例', 'Play sample')} <i class="up"></i></a>
          <a class="take-game" href="{escape(GAME.editor(english))}">{t('编辑路线', 'Edit route')} <i class="up"></i></a>
          {GAME.download(english, sizes)}
        </div>
        <div class="lesson-source">
          <a class="take-game" href="{project}" download>
            <i class="down" aria-hidden="true"></i>{t('下载工程', 'Download project')} <span>ZIP</span></a>
          <a class="digest" href="{project}.sha256" download>SHA-256</a>
        </div>
      </div>
    </section>"""
