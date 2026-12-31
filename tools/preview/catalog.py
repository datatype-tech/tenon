"""Playable scenes in the public release, including the original /play/ route."""
from dataclasses import dataclass
from html import escape
import json
from pathlib import Path

import pictures


@dataclass(frozen=True)
class Game:
    project: str
    cover: str
    title: str
    name: str
    genre: str
    category: str
    controls: str
    keys: str

    @property
    def route(self):
        return "/play/" if self.project == "meridian" else f"/play/{self.project}/"

    def link(self, english):
        return self.route + ("?lang=en" if english else "?lang=zh")

    def editor(self, english=False):
        if self.project == "meridian":
            return "/editor/?lang=en" if english else "/editor/"
        return "/editor/?template=" + self.project + ("&lang=en" if english else "")

    @property
    def image(self):
        return f"Tenon-{self.cover}.png"

    @property
    def archive(self):
        return f"Tenon-{self.cover}-Offline.zip"

    def download(self, english, sizes):
        """Keep the play surface and the keyboard-accessible offline link separate."""
        if sizes is None:
            return ""
        size = f"{sizes[self.project] / (1 << 20):.1f} MiB"
        label = "Offline" if english else "离线下载"
        name = (f"Download {self.name} offline · ZIP · {size}" if english else
                f"下载《{self.title}》离线版 · ZIP · {size}")
        hint = ("Unzip and open the HTML file in a desktop browser" if english else
                "解压后，用桌面浏览器打开 HTML 文件")
        return f"""<a class="take-game" href="/downloads/{self.archive}" download
      aria-label="{escape(name)}" title="{hint}"><i class="down" aria-hidden="true"></i>{label}
      <span>{size}</span></a>"""

    @property
    def member(self):
        return f"Tenon-{self.cover}.html"

    def play(self, english, offline=False):
        """Use a relative game path when double-clicking the local collection."""
        if not offline:
            return self.link(english)
        return "games/" + self.member + ("?lang=en" if english else "?lang=zh")

    def tile(self, english, sizes=None, offline=False, covers=None, width=""):
        name, genre, keys = ((self.name, self.category, self.keys) if english
                             else (self.title, self.genre, self.controls))
        image = pictures.image(self.image, covers, sizes=width, offline=offline)
        controls = ""
        if not offline:
            action = "Edit" if english else "编辑"
            detail = f"Open {name} in editor" if english else f"在编辑器中打开《{name}》"
            controls = f"""
    <a class="edit-game" href="{escape(self.editor(english))}" title="{escape(detail)}" aria-label="{escape(detail)}">
      {action} <i class="up" aria-hidden="true"></i></a>
    {self.download(english, sizes)}"""
        return f"""<article class="exhibit">
    <a href="{self.play(english, offline)}" class="tile">
    <div class="still">{image}
      <span class="start" aria-hidden="true"></span></div>
    <div class="meta"><h3>{escape(name)}</h3><span>{escape(genre)}</span></div>
    <p>{escape(keys)}</p>
    </a>{controls}
  </article>"""


LIBRARY = "Tenon-Arcade-Offline.zip"
CATALOG = Path(__file__).resolve().parents[1] / 'setup/installer/games.json'
GAMES = tuple(Game(**record) for record in json.loads(CATALOG.read_text(encoding="utf-8")))
FEATURE, TILES = GAMES[0], GAMES[1:]
