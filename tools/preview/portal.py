"""Render the static games collection. Navigation and language selection work without scripts."""
import lesson
import pictures
from catalog import FEATURE, GAMES, LIBRARY, TILES


def locale(english):
    return lambda zh, en: en if english else zh


def document(english, title, body, setup=False, offline=False):
    t = locale(english)
    home = t("/", "/en.html")
    target = t("/setup.html", "/setup-en.html")
    language = t("zh-CN", "en")
    switch = t("/setup-en.html", "/setup.html") if setup else t("/en.html", "/")
    button = (f'<a class="download action" href="{target}"><i class="down"></i>{t("安装引擎","Get Tenon")}</a>'
              if not setup else f'<a class="download action" href="{home}">{t("试玩游戏","Play games")}</a>')
    prefix = "assets/" if offline else "/"
    destination = f"""<a href="/gallery.html">{t('渲染画廊','Gallery')}</a>
        <a href="{FEATURE.editor(english)}">{t('网页编辑器','Web editor')} <i class="up"></i></a>"""
    if offline:
        home, switch = t("index.html", "en.html"), t("en.html", "index.html")
        button = f'<a class="download action" href="#games">{t("游戏库","Games")} · {len(GAMES)}</a>'
        destination = ""
    css = '<link rel="stylesheet" href="/setup.css">' if setup else ""
    return f"""<!doctype html>
<html lang="{language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#131416">
  <meta name="color-scheme" content="dark">
  <title>{title} · Tenon Engine</title>
  <link rel="icon" href="{prefix}mark.svg" type="image/svg+xml">
  <link rel="stylesheet" href="{prefix}arcade.css">
  {css}
  <link rel="stylesheet" href="{prefix}compact.css">
</head>
<body>
  <header>
    <div class="rail">
      <a class="brand" href="{home}"><img src="{prefix}mark.svg" width="38" height="38" alt="">TENON</a>
      <nav aria-label="{t('导航','Navigation')}">
        <a href="{home}#games">{t('离线游戏', 'Offline games') if offline else t('试玩','Games')}</a>
        {destination}
      </nav>
      <a class="lang" href="{switch}" lang="{t('en','zh-CN')}" aria-label="{t('English','简体中文')}">
        <i class="globe"></i>{t('EN','中文')}</a>
      {button}
    </div>
  </header>
  <main>
{body}
  </main>
  <footer class="rail"><strong>TENON ENGINE</strong>
    {destination}
    <a href="{home}">{t('首页','Home')}</a>
  </footer>
</body>
</html>
"""


def tile_width(index, count):
    """Match the first, regular and final rows of the responsive gallery."""
    wide = (0, 4, 2)[count % 3]
    desktop = "min(45vw, 820px)" if index < wide else "min(30vw, 540px)"
    tablet = "96vw" if count % 2 and index == count - 1 else "47vw"
    return f"(max-width: 344px) 95vw, (max-width: 1020px) {tablet}, {desktop}"


def collection(english=False, sizes=None, offline=False, library_size=0, covers=None):
    t = locale(english)
    title = t("子午庭", "Meridian")
    blurb = t("转动视角，寻找藏在雕像四周的三颗金珠。让它们依次落入光环，唤醒沉睡的庭院。",
              "Orbit the statue and find three golden beads. Align each with the halo to wake the courtyard.")
    cards = TILES if offline else [game for game in TILES if game != lesson.GAME]
    tiles = "\n  ".join(item.tile(english, sizes, offline, covers, tile_width(i, len(cards)))
                        for i, item in enumerate(cards))
    hint = ""
    if offline:
        hint = f'<p class="offline-tip">{t("游戏中按浏览器的后退键返回这里。", "Use your browser’s back button to return here.")}</p>'
    elif sizes is not None:
        description = t("下载 ZIP，解压后用桌面浏览器打开 HTML 即可离线游玩。",
                        "Unzip the download and open the HTML file in a desktop browser to play offline.")
        hint = f'<p class="offline-tip">{description}</p>'
        if library_size:
            amount = f"{library_size / (1 << 20):.1f} MiB"
            label = t(f"下载全部 {len(GAMES)} 款游戏", f"Download all {len(GAMES)} games")
            intro = t("解压后打开 index.html，也可单独下载每款游戏。",
                      "Unzip and open index.html, or download individual games below.")
            hint = f"""<p class="offline-tip">
        <a id="take-all" class="take-game" href="/downloads/{LIBRARY}" download
          aria-label="{label} · ZIP · {amount}"><i class="down" aria-hidden="true"></i>{label}
          <span>{amount}</span></a>　{intro}</p>"""
    if not offline:
        link = t("试改一个 Bid 工程", "Try an editable Bid project")
        hint += f'<p class="offline-tip"><a class="sample-jump" href="#lantern">{link} ↘</a></p>'
    cover = pictures.image(FEATURE.image, covers, hero=True, offline=offline,
                           sizes="(max-width: 720px) 100vw, (max-width: 1020px) 64vw, 69vw")
    more = (f'<a href="#games">{t("浏览游戏", "Browse games")} <i class="down"></i></a>' if offline else
            f'<a href="{FEATURE.editor(english)}">{t("在编辑器中打开","Open in editor")} <i class="up"></i></a>')
    hero = f"""    <section class="hero" aria-labelledby="featured">
      {cover}
      <div class="rail"><div class="intro">
        <p class="eyebrow">{t('MERIDIAN', 'FEATURED PUZZLE')}</p>
        <h1 id="featured">{title}</h1>
        <p class="blurb">{blurb}</p>
        <div class="actions">
          <a class="action" href="{FEATURE.play(english, offline)}"><i class="play"></i>{t('开始游戏','Play now')}</a>
          {more}
        </div>
        {FEATURE.download(english, sizes)}
      </div></div>
    </section>"""
    games = f"""    <section class="rail" id="games">
      <div class="heading"><h2>{t('更多试玩', 'More to play')}</h2>
        <span class="number">{len(cards):02d}</span>
      </div>
      {hint}
      <div class="games">
  {tiles}
      </div>
    </section>"""
    assert len(GAMES) == len({game.route for game in GAMES})
    label = t("离线游戏库", "Offline library") if offline else t("游戏与互动体验", "Games & experiences")
    workshop = "" if offline else "\n" + lesson.panel(english, t, covers, sizes)
    return document(english, label, hero + "\n" + games + workshop, offline=offline)
