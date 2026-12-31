# Tenon 便携编辑器

在没有安装 SDK 的电脑上也能打开 Tenon、编辑 Bid 源码和关卡、查看预制体与资源引用、修改动画图和时间轴。编辑器、引擎、示例工程、光追着色器与视频封装库都内置在一个可执行文件里。电脑需已安装支持现代 JavaScript 与 WebAssembly 的浏览器。

[编辑器操作指南](ide.md)和[过场视频导出](video.md)均随便携包提供。完整 SDK 提供脚本编译和多端构建。

## 在桌面启动

| 平台 | 程序 |
| --- | --- |
| Windows x64 | `TenonEditor.exe` |
| Linux x64 | `TenonEditor-linux-x64` |
| Linux ARM64 | `TenonEditor-linux-arm64` |

Windows 用户解压后双击程序。Linux 用户在解压目录执行以下命令，ARM64 把文件名改成相应版本。

```sh
chmod +x TenonEditor-linux-x64
./TenonEditor-linux-x64
```

在程序名后添加 `--lang zh` 或 `--lang en` 选择界面语言。可在[项目菜单](ide-workspace.md#语言与工程内容)中切换，无需更换端口。

启动器只监听本机回环地址。默认打开 [127.0.0.1:18791](http://127.0.0.1:18791/)。若浏览器没有自动打开，手动访问终端显示的地址。编辑期间保留终端，完成后按 Ctrl+C 退出。启动时加 `--no-open` 不会打开浏览器。默认端口被占用时可用 `--port 18792`。更换浏览器、用户配置、地址或端口，看到的项目库会不同。

点左上角工程名打开项目库。可切换中英文、搜索工程并选择 16 个内置模板。用「导入文件夹」读取独立副本。支持目录写入的浏览器可「另存工程文件夹」到新目录。建议从「子午庭」或「排练场」创建自己的副本。按 Ctrl S 将修改保存在本机浏览器，使用「导出 → 下载当前工程」备份 ZIP。清除浏览数据、使用隐私窗口或更换设备前请先备份。启动器本身只提供内置文件，没有远程 API，不接受工程写入或构建请求。

下载的 ZIP 在 `licenses/` 中附有运行时许可与模板资源署名。工程各自的资源来源见 `assets/CREDITS.txt`（如有）。

保存在浏览器中的旧工程可以直接继续编辑。新建和导入的工程采用[分开存储的大文件](ide-workspace.md#独立部署演示)，旧版项目库不会列出它们。换机器、换端口或回到旧版前，先下载当前工程 ZIP。

## 从编辑到构建

- F5 使用当前资源和模板预编译的脚本。任意关卡可以用独立相机试玩。Bid 高亮、代码补全、查找引用、重命名和检查点工具在本地工作。修改脚本后，编译器诊断与重新构建游戏需要完整 SDK。
- 过场时间轴可直接[导出 MP4 或 WebM](video.md#在浏览器导出过场)。渲染器和编码器支持以当前设备为准。
- 已安装完整 SDK 时，可[直接导入工程 ZIP](ide-workspace.md#从网页导入到本机)。也可将 ZIP 解压到独立文件夹，在安装了 Tenon SDK 与 Bid 的 Linux 上运行 `tenon check 工程目录` 和 `tenon editor 工程目录`，即可重新编译 Bid、运行自定义游戏并构建各平台版本。了解外部项目来源后再执行它的脚本。

## 在源码目录生成

首先生成网页编辑器。接着把静态目录传给打包器。运行这些命令需要已构建的 SDK、Web 导出工具链，以及对应平台的 GCC。

```sh
python3 -B tools/editor/sample.py build/bin/tenon build/EditorSite --photo
python3 -B tools/editor/desktop.py build/EditorSite --target all --zip -o build/Desktop
python3 -B tests/cli/ide_desktop.py build/EditorSite build/Desktop/TenonEditor-linux-x64
```

按需将 `all` 换成 `linux`、`linux-arm64` 或 `windows`。对应的编译器为 `x86_64-linux-gnu-gcc`、`aarch64-linux-gnu-gcc`、`x86_64-w64-mingw32-gcc`。只用干净的编辑器目录，目录中所有支持的文件都会写进程序。测试会从随机的本机端口逐项读取资源，并和输入文件比较。

使用 `--zip` 会在程序旁边生成各平台的 ZIP，每个压缩包都包含启动说明、编辑器和视频使用指南、程序和依赖的许可文件、素材署名。单独分发可执行文件时也需随附这些许可文件。Windows 程序未签名。
