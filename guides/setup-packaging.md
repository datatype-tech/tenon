# 打包与验收 Tenon 安装助手

使用已发布的安装器时，参见[安装、维护与升级](setup.md)。

## 从源码打包

准备 [Release 构建](development.md)和 [Web 与 Windows 交叉编译工具](portable.md)，另需 Go 1.25、LLVM 18 运行库、Bid 0.5.0 的构建目录、MinGW 与 Python 3.12。默认采用 Ubuntu 24.04 的库路径和随包版权声明。`tools/setup/build.py` 可显式传入 `--llvm`、`--llvm-notices` 与 `--go-notices`。

```sh
(cd tools/setup/installer && go test ./... && go vet ./...)
python3 -B tools/setup/release.py --build build --bid ../bid --output build/desktop-dist --web \
  --vulkan-headers build/_deps/vulkan_headers-src --esbuild "$(command -v esbuild)"
```

`--vulkan-headers` 指向本地 Vulkan-Headers 源码目录，`--esbuild` 指向 esbuild 程序。两项分别启用适配器构建工具和报告查看器。可以独立省略。`tools/setup/build.py` 也支持这两个参数。构建游戏库无需 NVIDIA SDK 或项目 ID，打包的工具不含 NVIDIA 库文件。

输出目录须为新路径。`packages/` 含两个安装程序及各自的校验文件。单独的桌面编辑器在 `tools/`。`--web` 额外构建十三个网页示例和引擎渲染的封面。桌面和网页版本共用一批初始化完成的工程，封面直接从这些工程生成。准备[静态站点](preview.md)时保留这些文件。为自己的游戏制作 MSI 或 DEB 见[游戏安装包](installers.md)。

默认打包时，多个示例程序中的相同数据块只保存一份。安装、修复和升级都会逐块读取，核验每个程序的完整 SHA-256。装好的游戏仍可独立运行，安装界面显示的是所需磁盘空间。需要将每个游戏完整存成一个 ZIP 条目时，直接调用 `tools/setup/build.py` 并加 `--flat-games`。

磁盘空间有限时可加 `--compact`。该选项临时创建 SDK 和游戏构建目录。每个游戏编好后释放临时工程中的中间对象。生成安装包和封面后再编译网页，逐项释放临时空间。最终保留安装包、校验文件、桌面编辑器、网页与封面。需要继续使用 `kit/` 或 `offline/` 时使用默认模式。

如需登记另一个旧版构建，在打包前用 `python3 -B tools/setup/upgrade_catalog.py 旧包目录/*.run 旧包目录/*.exe` 登记。只登记经过来源确认、带有对应 `.sha256` 文件的已发布安装包。脚本将各组件组合的完整清单摘要和显示用的构建编号写入 `tools/setup/installer/previous.json`。安装时会离线核对整份清单摘要，不凭版本号判断。清单格式变化需要单独评估兼容性。

## 验收成品

无需运行安装程序也能离线核对文件。用 `python3 -B tools/setup/audit.py build/desktop-dist/packages/*.run build/desktop-dist/packages/*.exe` 检查包和相邻校验文件、逐块还原程序并与清单比对。此步骤不会验证签名或代替实际安装测试。

在 Linux x64 使用 Node.js、Chrome、Python、构建工具和可选的 Wine x64 运行。验收脚本需要新的截图目录，会在该目录创建临时安装并在测试结束后清理。为 Wine 指定独立测试前缀。原生 Windows 和 WSL 仍需分别验收。

```sh
export CHROME="$(command -v google-chrome)"
export WINEPREFIX="$PWD/build/qa-wine"
xvfb-run -a python3 -B tools/setup/smoke.py build/desktop-dist build/setup-shots --wine /usr/lib/wine/wine64
python3 -B tests/cli/ide_sample.py build/bin/tenon "$(command -v node)" "$CHROME" build/desktop-dist/editor
```

第一项先核对安装器校验文件，再在含中文和空格的目录安装。覆盖路径浏览、语言切换、自动选择 Bid、只读检查、备份并修复两份主动改动的测试文件、从完成页启动本地项目、关闭安装器后继续编辑、用随包 SDK 编译新项目、从游戏库进入桌面编辑器、核对 13 款游戏的回放结果。传入 `--wine` 时额外比较 Linux 与 Windows 的结局 PNG。第二项读取相同版本的便携编辑器，检查 Wasm 与原生结果、工程导入导出、视频及音频、粒子和导航。

若已有受支持的旧版，使用下列命令验收升级。脚本会单独验证只安装编辑器、升级后追加游戏、已修改文件阻止升级、完整组件的图形界面升级、恢复目录内容和个人工程。两个 `packages` 目录都需要保留校验文件。

```sh
xvfb-run -a python3 -B tools/setup/upgrade_smoke.py build/previous/packages \
  build/desktop-dist/packages build/upgrade-shots --wine /usr/lib/wine/wine64
```

## 重建标志

标志由 `tools/setup/art/badge.py` 以榫卯图形生成三维几何，用 Tenon 的 CPU 路径追踪器输出。可用以下命令重建标志。

```sh
python3 tools/setup/art/badge.py build/mark
build/bin/tenon render --scene build/mark/Tenon.tnm --backend cpu --headless --quality photo \
  --width 1024 --height 1024 --tone filmic --spp 96 --threads 2 -o build/badge.png
```
