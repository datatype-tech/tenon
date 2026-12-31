"""Build an installation guide and download links from the actual package sizes and digests."""
from digests import sha256_file
from pathlib import Path

from catalog import GAMES
from portal import document, locale

PLATFORMS = {"Windows": "Windows-x64.exe", "Linux": "Linux-x64.run"}


def release(folder: Path):
    """Only serve the two expected installers with matching hash files."""
    for label, suffix in PLATFORMS.items():
        program = folder / ("Tenon-Setup-" + suffix)
        sidecar = folder / (program.name + ".sha256")
        digest = sha256_file(program).hexdigest()
        if sidecar.read_text().strip() != digest + "  " + program.name:
            raise ValueError(f"Unexpected digest for {program.name}")
        yield label, program, sidecar


def screenshots(t, english, additional):
    """Keep every screenshot and its full-size link usable without JavaScript."""
    suffix = "-English.png" if english else ".png"
    items = [("setup", "Linux" if "windows" in additional else t("安装助手", "Setup"),
              "Tenon-Setup", 1180, 800)]
    if "windows" in additional:
        items.append(("windows", "Windows", "Tenon-Setup-Windows", 1180, 800))
    if "folders" in additional:
        items.append(("folders", t("目录选择", "Folders"), "Tenon-Setup-Folders", 1180, 800))
    if "bid" in additional:
        items.append(("bid", "Bid SDK", "Tenon-Setup-Bid", 1180, 800))
    if "titles" in additional:
        items.append(("titles", t("选择游戏", "Games"), "Tenon-Setup-Titles", 1180, 800))
    if "library" in additional:
        items.append(("library", t("游戏库", "Library"), "Tenon-Setup-Library", 1180, 800))
    items.append(("projects", t("项目工作区", "Projects"), "Tenon-Projects",
                  1366 if english else 1440, 768 if english else 900))
    views = []
    for name, label, stem, width, height in items:
        checked = " checked" if name == "setup" else ""
        alt = t(f"查看{label}界面原图", f"View the full-size {label} screenshot")
        path = "/" + stem + suffix
        priority = 'fetchpriority="high"' if checked else 'loading="lazy" decoding="async"'
        views.append(f"""<input type="radio" name="screen" id="{name}-view"{checked}>
          <label for="{name}-view">{label}</label>
          <a class="screen" href="{path}"><img {priority} src="{path}" alt="{alt}" width="{width}" height="{height}"></a>""")
    return "\n          ".join(views)


def setup(english, packages, version, additional=()):
    t = locale(english)
    title = t("安装 Tenon", "Get Tenon")
    summary = t(f"一次下载，离线安装。选择安装位置，按需添加命令行工具，从 {len(GAMES)} 款游戏中勾选想玩的作品。安装助手会检测已有的 Bid SDK。",
                f"Choose a folder, add the command-line tools and select any of {len(GAMES)} games. Setup checks for an existing Bid SDK. "
                "The entire package installs offline.")
    platforms = ""
    for label, program, sidecar in packages:
        size = program.stat().st_size / (1 << 20)
        platforms += f"""<div class="offer">
          <a class="action" href="/downloads/{program.name}" download>
            <i class="down"></i>{label} x64</a>
          <span>{size:.1f} MiB · <a href="/downloads/{sidecar.name}" download>SHA-256</a></span>
        </div>"""
    notes = t("候选版，尚未进行代码签名。安装前请核对 SHA-256。",
              "Unsigned release candidate. Check the SHA-256 digest before installing.")
    body = f"""    <div class="rail">
      <section class="get">
        <div>
          <p class="eyebrow">TENON ENGINE &nbsp; {version}</p>
          <h1>{title}</h1>
          <p class="blurb">{summary}</p>
          <div class="offers">{platforms}</div>
          <p class="note">{notes}</p>
        </div>
        <div class="screens" role="group" aria-label="{t('界面预览','Screenshots')}">
          {screenshots(t, english, additional)}
        </div>
      </section>
      <section class="system">
        <h2>{t('安装说明', 'Installation')}</h2>
        <article><h3>Windows x64</h3>
          <p>{t('双击 .exe 选择目录。编辑器和游戏在 Windows 中直接运行。命令行工具和 Bid SDK 需要已配置的 x64 Ubuntu 24.04 WSL 环境。',
                'Open the .exe and select a folder. The editor and games run on Windows. The command-line tools and Bid SDK need Ubuntu 24.04 x64 in WSL.')}</p>
        </article>
        <article><h3>Linux x64</h3>
          <p>{t('在 Ubuntu 24.04 的下载目录运行以下命令。请选择当前用户可写的目录。', 'In Ubuntu 24.04, run these commands in the download folder. Choose a location you can write to.')}</p>
          <pre>chmod +x Tenon-Setup-Linux-x64.run
./Tenon-Setup-Linux-x64.run</pre>
        </article>
        <article><h3>{t('校验与升级','Verify and update')}</h3>
          <p>{t('用原安装包选择已安装目录，点「校验文件」。校验通过可添加组件。遇到损坏可选「修复文件」，原文件会备份在安装目录下。', 'Open the original installer, choose the existing folder and select Verify files. Add components after verification. Repair backs up changed files in the installation folder.')}</p>
          <p>{t('用新版安装包选择旧目录。识别到受支持的版本后，点「检查更新」查看差异。关闭 Tenon 再点「备份并升级」。',
                'Select your old folder in the new installer. For supported releases, select Review update, close Tenon and choose Back up and update.')}</p>
        </article>
        <article><h3>{t('安装内容','Included')}</h3>
          <p>{t('启动时可切换语言。已有 Bid 版本、绑定生成和标准库检查均通过后，将复用本机 SDK。也可以手动选择安装随包副本。',
                'Switch languages as Setup starts. Setup reuses Bid after testing its version, binding generator and standard library. You can also select the bundled SDK.')}</p>
          <p>{t('在「示例游戏」右侧点「选择」，可只安装《子午庭》《夜港灯笼》等喜欢的作品。安装后能从游戏库离线试玩或打开对应工程。编译项目还需准备 CMake 3.28 或更高版本、Ninja、C/C++ 工具链和 Python 3。', 'Click Choose next to Sample games to install just the titles you want, such as Meridian and Night Quay. Open the library to play offline or edit their projects. To build projects, install CMake 3.28+, Ninja, C/C++ tools and Python 3.')}</p>
          <p><a class="sample-jump" href="{t('/', '/en.html')}#lantern">
            {t('下载示例工程《夜港灯笼》', 'Get the Night Quay sample project')} ↗</a></p>
        </article>
      </section>
    </div>"""
    return document(english, title, body, setup=True)
