# 在导出游戏中使用 DLSS

Windows x64 的 `game.exe`、Linux x64 的 `game-live` 和独立 `linux-live/game` 使用同一套 Vulkan Compute 路径。[完整 Linux 客户端](dlss.md)可复用同一份 Linux 适配器，沿用自己的光追、计算和呈现路径。Web 使用 WebGPU 或 WebAssembly。默认安装不附带 NVIDIA SDK、NGX 模块、模型或厂商运行库。

## 准备适配器

在 Linux x86-64 开发机上使用与播放器配套的 Tenon SDK，另备获准使用的 [NVIDIA SDK](https://github.com/NVIDIA/DLSS)、项目 UUID、对应平台的运行库和驱动。两种适配器共享 ABI 版本、相机、重建输入和设置。由同一版 SDK 生成游戏和模块。安装目录中的 `share/tenon` 含以下脚本、Tenon 接口源码及 Vulkan 头文件。

```sh
S="$PREFIX/share/tenon"
V="$S/portable/include"
mkdir -p "$PWD/modules"
python3 "$S/tools/ngx_linux.py" --sdk "$DLSS_SDK" --vulkan "$V" \
  --project-id "$NGX_PROJECT_ID" -o "$PWD/modules/libtenon_ngx.so"
python3 "$S/tools/ngx_windows.py" --sdk "$DLSS_WIN_SDK" --vulkan "$V" \
  --msvc "$MSVC_X64_LIB" --project-id "$NGX_PROJECT_ID" -o "$PWD/modules/tenon_ngx.dll"
```

- Linux 脚本使用 `CC` 和 `CXX`，默认 `cc` 和 `c++`。也可从源码配置[完整 NGX 构建](upscaling.md#可选-nvidia-ngx-构建)，用 `cmake --build build-ngx --target tenon_ngx` 生成 `build-ngx/lib/libtenon_ngx.so`。
- Windows 脚本默认使用 `x86_64-w64-mingw32-gcc`、`clang++-18` 和 `lld-link-18`。`MSVC_X64_LIB` 指向含 `msvcrt.lib`、`msvcprt.lib` 和 `vcruntime.lib` 的 MSVC `lib/x64` 目录。SDK 需有 `lib/Windows_x86_64/x64/nvsdk_ngx_d.lib`。可通过 `--cc`、`--cxx`、`--link` 指定工具。
- 在目标设备按 NVIDIA 提供的步骤配置运行库。若特性库单独存放，运行游戏前把 `TENON_NGX_RUNTIME_DIR` 设为可信的本地绝对目录。Linux 使用 UTF-8，Windows 使用带盘符的路径。空值使用默认查找规则。此变量只提供特性库搜索路径。

## 在游戏库检查设备

[安装助手](setup.md)中的十三款离线游戏、独立导出的游戏和完整 Linux 客户端可以共用同一平台的适配器。安装助手不提供 NVIDIA 运行库。只加载来源可信、与游戏版本匹配的 Tenon 适配器。设备检查会执行文件里的代码。

1. 在 Tenon 游戏库中点击语言菜单旁的芯片图标。选择「选择文件」，在系统窗口中打开本地的 `tenon_ngx.dll` 或 `libtenon_ngx.so`。这个位置只接受 Tenon 适配器。Linux 需要 Zenity、KDialog 或 Tk 的 `wish`。
2. 确认文件名。展开 SHA-256 可以对照构建方给出的校验值。游戏库会检查文件类型、架构和接口名称，并在启动前复核内容。此检查无法证明发布者身份。
3. 如果运行库单独存放，在「NVIDIA 运行库」一栏点击「指定运行库」，选取可信目录中的任一 DLSS 特性库。游戏库会把该目录传给 NGX。使用默认搜索位置时可跳过此步。
4. 核对显示的特性库文件名与 SHA-256。选择器会检查下表中可识别的 x64 文件，允许 Linux 目录内的相对符号链接。请确认整个目录可信。这里显示的名称仅代表找到了文件，实际支持范围由设备检查确定。
5. 点击「检查设备」，为当前游戏选择画质。更换或清除任一选择都会清空此前的设备检查。取消选择或提交不兼容文件会保留原设置。已选择的运行库缺失或变更后，需重新选择并检查。
6. 所有选择仅在本次游戏库会话中有效。退出所有游戏后，可分别点「恢复默认」回到启动时的配置。普通启动、编辑器和原生性能基线不会使用本次覆盖。

| 功能 | Windows x64 | Linux x86-64 |
| --- | --- | --- |
| 超分辨率 | `nvngx_dlss.dll` | `libnvidia-ngx-dlss.so` |
| 光线重建 | `nvngx_dlssd.dll` | `libnvidia-ngx-dlssd.so` |
| 帧生成 | `nvngx_dlssg.dll` | `libnvidia-ngx-dlssg.so` |

Linux 也接受带数字版本后缀的文件，例如 [NVIDIA DLSS SDK v310.9.16](https://github.com/NVIDIA/DLSS/tree/v310.9.16/lib/Linux_x86_64/rel) 中的 `libnvidia-ngx-dlss.so.310.9.16`。运行库目录与 NGX 的可写缓存目录分开配置。

也可在启动前设置环境变量。以下设置仅影响从当前终端启动的程序。

```sh
export TENON_NGX_MODULE_PATH="$HOME/Tenon-NGX/libtenon_ngx.so"
./Tenon-Games --lang zh --game meridian
```

```powershell
$env:TENON_NGX_MODULE_PATH = 'D:\Tenon NGX\tenon_ngx.dll'
.\Tenon-Games.exe --lang zh --game meridian
```

- 变量须指向单个绝对文件。Windows 使用带盘符的本地路径。值无效时会停止查找。移除变量或设为空值后，播放器只找可执行文件旁的 `libtenon_ngx.so` 或 `tenon_ngx.dll`，不扫描工作目录。此变量不控制导出包内容。
- 自动查找只检查文件是否存在。检测到适配器或配置了路径时，当前游戏会出现「DLSS」按钮。正常启动仍遵循游戏自己的画质和玩家偏好。
- 「输出分辨率」也可以选择 16:10 和超宽屏。比如 1920 × 1080、2560 × 1080 和 3840 × 1080 是独立选项。改变宽度后要重新检查设备，性能对比会沿用通过检查的宽高。
- 选择自动帧生成后，可让显示目标跟随显示器，也可以选择 30 至 1000 Hz 的常用档位。动态分辨率按实渲帧率调整输入尺寸。显示目标用于选择插帧倍率。检查会核对游戏实际接受的两种目标，切回固定倍率会清空显示目标。
- 点击「检查设备」后，游戏先在临时目录执行 `--headless --no-audio --dlss-info`。结果显示适配器提供的设备、驱动标识、输入范围、功能支持情况和显存。显存估算和实际分配分开列出。缺少的字段不显示。
- 勾选「在窗口中验证三帧渲染」后，初始化通过会短暂打开 Vulkan 窗口，以临时存档运行当前游戏。Reflex 选择自动或关闭时可自行勾选，要求开启或增强时必须做窗口检查。检查可取消，两步共享 24 秒超时。
- 在「重建与帧生成」中检查四种组合，比较超分（SR）和光线重建（RR）各自关闭、开启帧生成（FG）的结果。若当前关闭 FG，开启组使用自动倍率。显式模型只用于原来的重建路径，另一条路径使用驱动默认值。
- 「图像模式」依次检查质量、均衡、性能、超级性能与 DLAA。DLAA 固定输入尺寸。「帧生成倍率」比较关闭、自动与固定 2 至 6 倍共七项，只有自动模式使用目标刷新率。
- 「全部画质与组合」按五档画质各查四种组合，共二十项。每项使用相同的输出尺寸和 Reflex 设置。这组检查与下文的命令行验收套件覆盖不同场景。
- 点击「停止」可保留已完成的结果。点击下载图标把 `tenon.device-check.v1` 报告保存到本地。`interrupted` 表示未跑完，`rows` 逐项列出设置和报告，`phase` 区分初始化通过、窗口通过和尚未验证。`recorder` 标明测试适配器，记录器通过不代表驱动支持。可在[编辑器里对照两次检查](benchmark.md#在编辑器对照报告)。
- 窗口验证开启时，每组初始化成功后分别验证三帧。检查期间可以关闭对话框来取消剩余组合。原组合通过时保持选中，否则预选第一个通过的组合。点任一结果可查看该组的驱动、输入尺寸和失败原因。修改参数会清除对照表。只有点击「本次使用」才会更改启动选项。测试适配器的结果会单独标记。
- 游戏库会核对两次启动的显卡、驱动、输入范围与档位，并检查逐帧采样抖动、历史重置、实际倍率、呈现顺序、Reflex 模式及启用时的递增标记。报告分别列出实渲、实际提交的插帧和重置次数。若检查失败，调整配置后重试。
- 首帧需要建立历史。例如连续三帧只重置一次，固定 4 倍时后两次各插入三帧，报告应为 3 实渲、6 插帧。自动模式可降至 1 倍。零插帧表示没有提交中间帧，无法由此验证生成画质。队列提交次数不能衡量显示器的实际刷新率。
- 「本次使用」只对当前游戏和游戏库窗口生效。再次修改参数需要重新检查。点击「使用游戏设置」或重新打开游戏库可取消覆盖。游戏内用 F1 打开画质设置，按 Tab 进入设备页。
- 初始化或三帧检查通过后，仍需在目标设备验证长时间运行、延迟、帧率和画质。出现「测试适配器」时，记录器不会调用 NVIDIA 推理。

## 随游戏导出

本地编辑器的「导出 → 桌面导出与 DLSS」可单独确认每个目标所带的适配器。先在启动编辑器的终端中配置以下变量。该面板默认不附带任何模块，勾选后显示文件大小和 SHA-256。刷新时会取消勾选已更换的模块。来源由本地环境决定，浏览器只发送所选平台和摘要。快捷导出和命令行直接使用已配置的变量。

| 目标 | 适配器路径变量 | 包内位置 |
| --- | --- | --- |
| Linux x64 完整版 | `TENON_PACKAGE_NGX_LINUX` | `bin/libtenon_ngx.so` |
| Linux x64 轻量版 | `TENON_LIVE_NGX_LINUX` | `libtenon_ngx.so` |
| Windows x64 | `TENON_LIVE_NGX_WINDOWS` | `tenon_ngx.dll` |
| 全平台 | 两个 `TENON_LIVE_NGX_*` 平台变量 | Linux 两个程序共用一份，Windows 单独一份 |

引擎先在本地检查架构。Linux 使用 `nm` 或 `llvm-nm`，Windows 交叉编译使用 `x86_64-w64-mingw32-objdump` 或支持 PE 的 `objdump`，检查动态库是否导出 `tenon_ngx_live`。检查不加载模块。若文件、随附说明或内容摘要在确认后发生变化，编辑器会停止这次导出。成品进入发布历史前还会核对目标目录。检查结果不代表适配器 ABI、硬件或驱动验证通过。

```sh
export TENON_PACKAGE_NGX_LINUX="$PWD/modules/libtenon_ngx.so"
tenon package Island --target linux -o "$PWD/LinuxDesktop"
export TENON_LIVE_NGX_LINUX="$PWD/modules/libtenon_ngx.so"
export TENON_LIVE_NGX_WINDOWS="$PWD/modules/tenon_ngx.dll"
tenon package Island --target linux-live -o "$PWD/Linux"
tenon package Island --target windows -o "$PWD/Windows"
```

只设置目标所需的环境变量。`--target all` 会把 Linux 模块放到 `linux/bin`，Windows 模块放到 `windows`。发布前检查随附材料。可把 `TENON_LIVE_NGX_NOTICE` 指向自己的 UTF-8 说明文件，最多 1 MiB，打包后见 `licenses/NGX.txt`。构建工具只接收明确指定的本机普通文件，校验目标架构和入口，按 SHA-256 确认构建副本。手工放入或改过的同名文件会阻止覆盖。清除变量并重新构建会移除构建目录中未改动的旧副本。

## 运行和诊断

```sh
G="$PWD/Linux/game"
"$G" --dlss quality --dlss-rr on --dlss-info --width 1920 --height 1080
"$G" --dlss balanced --headless --width 1920 --height 1080 --ticks 12 \
  --demo --stride 1 --no-audio --capture Balanced.png --trace Balanced.json
"$G" --window --dlss quality --dlss-target 60 --dlss-rr on --present vulkan \
  --frame-generation auto --frame-target 144 --reflex on --width 1920 --height 1080 \
  --demo --ticks 120 --stride 1 --trace Motion.json --capture Motion.png
```

| 入口 | 行为 |
| --- | --- |
| `--dlss on` 或 `quality`、`balanced`、`performance`、`ultra-performance`、`dlaa` | 强制使用项目档位或显式档位。`--dlss off` 关闭重建，`--dlss-info` 只执行无窗启动检查 |
| `--dlss-rr on` | 输入漫反射、镜面、法线、粗糙度和镜面命中距离。`--rr-model` 选 `default`、`D`、`E`、`F` |
| `--dlss-model` | 超分或 DLAA 模型提示可用 `default`、`J`、`K`、`L`、`M`。只有当前路径的提示生效，选择结果由运行库决定 |
| `--dlss-target` | 0 固定尺寸，30 到 1000 按真实帧耗时调节内部尺寸。DLAA 固定原生尺寸 |
| `--frame-generation` | `off`、`2x` 到 `6x` 或 `auto`。实际倍率受设备与运行库限制。`--frame-target` 仅用于 `auto`，0 跟随屏幕或指定 30 到 1000 Hz |
| `--present` | `auto` 优先使用 Vulkan 交换链，可退回普通窗口。`vulkan` 强制交换链，`surface` 走 SDL 或 GDI 并回读中间帧 |
| `--reflex` | `auto`、`off`、`on`、`boost`。显式开启需 Vulkan 窗口与 `VK_NV_low_latency2` 支持 |

在项目编辑器的画面设置中选择可用、优先或禁用。脚本 `allow_dlss=false` 禁止启用。优先模式启动失败时沿用原有光追和 AA 配置，显式冲突返回 2，强制功能不可用返回 77。停止帧生成或更换项目策略后再比较 CPU 基准。在支持的导出版本里，用 F1 可在运行中切换重建设置。重建期间 F4 和独立光追宽度由重建器接管，可用 F9 检查原始通道。

帧生成只在桌面窗口运行。Tenon 的自适应控制器按真实帧耗时选倍率。游戏逻辑、录制、离线音频、截图和计时按真实帧推进。镜头切换时重置历史。先保存无界面背景，再输入合成图与 R8 覆盖率。用 `TENON_DLSS_UI_ALPHA=0` 可关闭透明度输入作对照。`TENON_NGX_TRACE=1` 输出逐帧重建与呈现顺序，`--trace` 留下实际输入尺寸、历史、HUD、倍率和驱动计时，可在[帧分析器](debugging.md)中查看。

### 在游戏中切换重建

游戏目录包含对应平台的适配器、项目允许 DLSS 且当前使用 Vulkan 渲染时，按 F1，选右上角的「Tab / DLSS」。键盘用 Tab 在普通画面设置和重建页之间切换。手柄默认用 Y 或三角键。上下选行、左右调整，也可点箭头或滚动鼠标。Esc 放弃，Enter 应用。正在采集帧序列时不能更换重建配置。

- DLSS 一行可选关闭、质量、均衡、性能、超级性能和 DLAA。关闭后恢复普通抗锯齿与射线宽度。DLAA 使用原生尺寸。
- 光线重建和普通超分分别保留模型提示。驱动可能忽略提示。把「渲染帧率」调成固定可关闭动态输入。
- 帧生成可关闭，使用自动倍率或指定 2 至 6 倍。自动时可以选择显示目标，默认跟随显示器。Reflex 只在 Vulkan 呈现时可调。
- 重建页顶部显示上次提交的输入和输出尺寸。帧生成开启时还会显示最近的倍率和本次设备会话返回的上限。左右切换会跳过超过上限的倍率。例如上限为 3 时，从关闭向左会选中 3 倍。重置帧或暂停时实际倍率可降到 1。
- 改目标帧率或在已启用的倍率间切换，可继续使用原来的图像和模型。修改档位或模型时复用相容的设备。改变光线重建、启停帧生成或更换延迟策略需重新协商 Vulkan 扩展，首次创建管线可能需要几秒。窗口和关卡保留，恢复时清空画面历史。
- 驱动或适配器拒绝设置时，播放器尝试恢复原配置，菜单保留在重建页。如果系统无法恢复原设备，播放器会退出。首次开启帧生成前还没有协商上限，菜单会提供全部请求选项。切换设备后需以新会话的结果为准。

带 `--save-dir saves` 运行时，成功应用的重建设置单独保存在 `saves/tenon-dlss.v1`。再次启动会先验证整份配置，设备或驱动不再支持时会重试项目设置。无窗口、固定步数、回放、续玩、信息查询和强制软件渲染忽略保存的重建设置。显式指定重建、帧生成、Reflex、呈现、抗锯齿或射线宽度时，以本次启动参数和项目设置为准。要恢复默认值，退出游戏后移走这份偏好文件。

### 暂停和恢复

在 `draw` 中调用 `capture.render` 之前，用 `capture.interpolate=!paused` 关闭暂停画面的插帧。标题菜单、设置面板和加载画面也可使用该字段。恢复时第一帧重新建立历史，下一帧才输出中间帧。截图、音频和回放仍按真实帧运行。跟踪记录中的 `generated` 和 `frameMultiplier` 分别为额外呈现次数和该帧选定的倍率。

开启 `TENON_NGX_TRACE=1` 后，支持统计回调的模块会报告[重建显存和帧生成估算值](dlss.md#在桌面编辑器试用五个档位)。此信息只用于诊断。

## 从游戏导出帧序列

### 在游戏库录制与回看

1. 选中游戏，点击相机。先选「软件渲染」或 Vulkan，再选输出尺寸。若已在「设备检查」应用不超过 1920 × 1080 的设置，可直接选「原生对比」。该模式锁定同一输出尺寸，先后运行原生和重建两遍。固定 2× 到 6× 帧生成还可以选「补拍插帧基准」，在第三遍按游戏模拟时刻绘制参考图。
2. 点击「开始录制」。程序在临时目录运行固定演示，通常每 6 个模拟步绘制一次，共绘制 16 次。为使每个插帧时刻都落在整数步上，选择补拍后 4× 和 5× 会分别使用 4 步和 5 步。画面较大或插帧较多时只保留部分画面，始终包含首尾。录制不会读取或写入玩家存档。停止录制会保留之前跑完的各遍。
3. 通过滑块或左右按钮逐张看图。「重建」按呈现顺序显示插帧及实渲帧。选择「同帧划分」拖动分界，或选择「绝对差 ×4」。默认只对照同一步的实渲帧。有配套的补拍基准时，也可以看每张插帧与原生实渲的差异。图中差值放大四倍，数字是原始 RGB 通道平均绝对差，范围 0 到 255。
4. 点「分析整段」打开逐帧指标，或点击下方的 ZIP 按钮分别保存。复核插帧时请同时打开「重建」和「补拍」两份 ZIP，见[对齐游戏时钟](frame-comparison.md#对齐游戏时钟)。游戏库只在本次会话保留最近一次录制，请在下一次录制或退出前下载。需要重新打开时可用[编辑器离线回看](dlss.md#离线回看帧序列)。要测速度，请单独使用[性能测试](benchmark.md)，避免图片回读和编码影响耗时。

### 使用命令行录制

桌面游戏使用 `--frames-zip 新文件.zip`，无须安装 Python。以下两次运行均从第一个模拟步开始。可以先用软件渲染验证导出，再在支持帧生成的机器上检查界面与运动。

```sh
"$G" --headless --renderer software --demo --width 640 --height 360 \
  --ticks 60 --stride 3 --capture End.png --frames-zip Walk.zip
"$G" --window --renderer gpu --present vulkan --demo --width 1920 --height 1080 \
  --ticks 3 --stride 1 --dlss quality --frame-generation 3x --frames-zip Steps.zip
```

- 保留 2 到 120 次绘制，最后不足 `--stride` 个模拟步时单独绘制。尺寸上限为 1920 × 1080。该功能与 `--photo`、`--realtime`、`--dlss-info` 互斥。
- 使用最终合成图。采集帧生成时，按实际顺序保存被采样的实渲帧和各自之前的插帧。切镜和暂停时允许没有插帧。首尾必存，程序按像素预算选择中间帧。启用采集会增加回读和 PNG 编码开销。
- 进入桌面或网页编辑器的项目菜单，选择「打开帧序列」。可拖入另一份与基准比较，详见[离线回看](dlss.md#离线回看帧序列)。归档不会覆盖已有文件。若游戏提前退出，或录制期间改变输出尺寸，采集可能失败。

在完整 SDK 上用 [`tenon qualify score`](frame-comparison.md) 比较两份 ZIP。可只检查插帧，限定字幕或角色轮廓区域，并按每帧误差、区块误差、结构相似度和时序变化设定验收条件。

## 游戏库性能对比

设备检查通过并应用设置后，点击折线按钮，使用[游戏库性能测试](benchmark.md)对比同一演示的两次运行。报告保留实际帧间隔和各次生成的帧数。测试适配器会显示专门标识。

## 实机验收

```sh
tenon qualify run --client "$G" --build Island-rc --live-suite --evidence \
  --require live-dlss --require live-dlss-rr --require live-dlss-fg2 -o LinuxQA
tenon qualify report LinuxQA/record.json -o Devices.html
tenon qualify kit --client Windows/game.exe --build Island-rc -o WindowsCheck.zip
```

在原生 Windows 解压后，从 `Tenon-Check` 执行以下命令。双击 `TenonCheck.exe` 只做基础回放检查。

```powershell
py -3 qualify.py run --client .\windows\game.exe --build Island-rc --live-suite --evidence --require live-dlss -o WinQA
```

`--live-suite` 采集 20 个导出播放器配置，`--dlss-suite` 检查完整客户端。可只用 `--require live-配置名` 选择要验收的配置，名称对应[完整配置表](dlss.md)。要求的能力缺失时返回 77，实际测试失败返回 1。`live-dlss-hud` 需演示在前三帧都绘制 HUD。`live-reflex-boost` 还要有完整驱动计时。保留 `record.json`、真实帧 PNG 和追踪 JSON。`tenon qualify compare` 可用 `--channel live-dlss` 等名称对照同档位的两次采集。

同时采集独立插帧证据时可运行以下命令。

```sh
tenon qualify run --client "$G" --require live-dlss-fg2 --evidence --frame-evidence -o FramesQA
tenon qualify frames FramesQA --channel live-dlss-fg2 -o Playback.zip
```

第一遍保留正常呈现的性能记录。第二遍用同一设备和配置采集，另外保存 `live-dlss-fg2-frames.json`、`live-dlss-fg2-frames.zip`。第二遍输入尺寸与自动倍率允许变化。导出前会逐项复核两次采集的文件和序列内所有 PNG 的摘要。没有实际采到插帧的自适应配置会标记待验。

`portable.reconstruction` 用测试模块核对实际 Vulkan 输入、镜头与物体运动、粒子遮罩、呈现和错误处理。它使用标记帧和图像搬运，不执行模型推理。Wine 和软件设备不能通过真机验收。上机后仍要对运动细节、文字、透射、遮挡边缘、延迟、耗电和长时间稳定性作人工复核。
