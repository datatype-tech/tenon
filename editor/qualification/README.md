# Tenon · 设备验收

解压整个测试包，用浏览器打开 Matrix.html。载入本机或其他设备导出的 JSON，选择同一版本，点表格查看证据。记录只在本机处理，可以导出为单个 HTML。保留原始 JSON 便于复核。设备型号、驱动信息和错误日志可能包含本地路径，分享前请检查。

## 检查带 NGX 模块的桌面游戏

附带的 Python 工具可在原生 Windows 和 Linux 的 RTX 设备上检查导出游戏。Windows 用户先解压整个目录。

```powershell
py -3 qualify.py run --client .\windows\game.exe --build demo-1 --live-suite --evidence --require live-dlss -o LiveQA
```

Linux 用 `python3 qualify.py`，客户端选 `game-live` 或独立 Live 包的 `game`。对应的 NGX 模块需在程序旁边。若特性库单独存放，请将 `TENON_NGX_RUNTIME_DIR` 设为已配置的绝对目录。

`--live-suite` 分别检查 20 个配置，真实帧输出为 1920 × 1080。也可以省去该选项，仅以 `--require live-dlss-rr` 等名称指定必测项。每项核对原生 GPU、模块和客户端的校验值、逐帧记录和 PNG。生成帧要有连续的 Vulkan 呈现，界面测试需要游戏启动即绘制 HUD。缺少要求的能力返回 77，失败返回 1。将整个结果文件夹留作复核，载入 `record.json` 查看汇总。

窗口模式会在支持的客户端上记录 Vulkan 提交明细。报告列出呈现调用和相邻提交间隔的 P95。驱动提供显示时间时还包括相邻显示间隔。用 `--evidence` 保留原始追踪，回到安装了完整引擎的电脑后运行 `tenon frames Live/live-dlss-fg3.json --metric queueGap -o frames.html` 即可按帧逐项核对。文件名以自己采集的通道为准。

使用新版 NGX 模块时，验收工具把驱动报告的超分、光线重建和帧生成可用性保存在 `metrics.ngxCapabilities`。即使启动失败或日志很长，也可展开该项查看最低驱动版本、更新提示和查询错误。未初始化 NGX 或旧模块没有返回这些字段时不显示。通过条件仍要求真实设备、实际重建和相应的逐帧记录。

## 双击验证 Windows 游戏

若根目录中带有 `TenonCheck.exe`，请将整包解压到有写权限的文件夹，双击这个程序。无需安装 Python。测试会在同级新建 `Test-日期-时间-毫秒-进程号`，打开其中的 `Report.html` 查看结果。合并多台机器时复制 `record.json`。截图、日志、输入录制和离线 WAV 留在本机，排查失败时再单独查看。不要从 ZIP 预览窗口内启动。

程序会核对随附客户端的 SHA-256，在独立目录中录制 24 步游戏、回放两次，检查 CPU 和 Vulkan 光追日志、完整解码的 PNG 和可选的 48 kHz 立体声 WAV。只有原生 Windows 上的独显或集显完成四帧计算光追才通过显卡项。检测完成后按回车键退出。批量测试可用 `TenonCheck.exe --batch`，通过返回 0，失败返回 1，显卡或系统待验返回 77。输入录制、回放和 GPU 检查各限时四分钟。

## 命令行检查其他桌面客户端

需要 Python 3.9 以上。用自己的轻量版游戏替换下方的目标文件，保持客户端目录结构。请在目标机器运行。命令只在临时目录里启动游戏、录制输入、重放、检验截图和帧记录，最后写一份新报告。

```powershell
py -3 qualify.py run --client .\windows\game.exe --build demo-1 -o Windows.json
```

```sh
python3 qualify.py run --client ./linux/bin/game-live --build demo-1 -o Linux.json
python3 qualify.py run --engine ./Tenon/bin/tenon --build demo-1 -o GPU.json
python3 qualify.py report Linux.json Windows.json GPU.json -o Review.html
```

完整 Linux 引擎会检查 CPU 参考帧、物理 NVIDIA 显卡和 NGX。要验收 DLSS，需要带 NVIDIA NGX 的完整构建和匹配的驱动与硬件。加 `--require rtx --require dlss` 可以强制要求证据。命令行返回 0 表示选定的必测项通过且没有失败，77 表示必测项未覆盖，1 代表测试失败或输入错误，2 代表参数错误。没有 `--require` 时请检查报告中的待验项目。

在支持帧生成的机器上运行 `--dlss-suite --require dlss-hud`。字幕重组一项使用序章截取三帧，检查光线重建、两倍帧生成、Vulkan 窗口和设备端 R8 透明度。点开结果可以查看每帧指令数和上传字节数。静止字幕在首帧后可能不需要上传。请另行检查插入帧的字幕边缘和运动拖影。

## 检查独立的帧生成序列

在能运行 Vulkan 窗口的 RTX 设备上，给引擎验收增加单独一次回读。需要完整引擎、NGX 适配器和受支持的驱动。

```sh
tenon qualify run --require dlss-fg2 --frame-evidence --evidence -o FG
tenon qualify frames FG --channel dlss-fg2 -o Compare-frames.zip
```

`frames` 会核对主截图、序列目录、所有采样 PNG 和摘要。也可在装有 Python 的验收包中使用 `python3 qualify.py frames`。打开 Tenon 项目菜单中的「打开帧序列」即可离线查看。该序列不含耗时，性能数据来自另一次不回读插帧的正常呈现。只保留 JSON 时可以查看采集数量和摘要，不能验证图片。

完整 Linux SDK 支持 `tenon qualify score Compare-frames.zip --reference Baseline.zip -o Metrics.json`，可追加 `--region X Y W H` 后按原图坐标比较局部 RGB、区块亮度 SSIM 和连续变化。插帧也可以和 2 至 6 倍的密集实渲对齐。用 `tenon qualify score --help` 查看检查条件或查阅源码包内的 `guides/frame-comparison.md`。独立验收 ZIP 不包含本机评分库。

同样可以在原生 Windows 或 Linux 上为有 NGX 适配器的导出游戏运行 `--client` 和 `--require live-dlss-fg2`。在 `frames` 中把频道改为 `--channel live-dlss-fg2`，并保留原目录中的主追踪文件和独立采集的 `-frames.json`。播放器需要支持 `--frames-zip`。

## 比较跨端截图

在完整 SDK 的命令后加 `--evidence`，把 `-o` 改为新目录名。输出包含 `record.json`、已验证的截图、输入录制、帧轨迹和游戏提供的离线混音。选用 `--full-hd` 时两端都要开启。Windows 双击版在制作 ZIP 时选定档位。

```sh
tenon qualify run --client ./linux/bin/game-live --build demo-1 --full-hd --evidence -o Linux
tenon qualify kit --client ./windows/game.exe --build demo-1 --full-hd -o Win.zip

# 把测试机生成的一个 Test-* 目录复制回来，保留其文件名和内容
tenon qualify compare Test-* --reference Linux --channel cpu --channel gpu \
    --pixels --tolerance 2 --max-changed 16 --json -o Compare.html > Compare.json
```

快速档输出 320 × 180，内部追踪 160 × 90。全高清档在四帧中都追踪 1920 × 1080，开启 TAA 和高档光照。运行中的录制、回放和 GPU 测试每项最长四分钟。请用相同内容及配置比较同一后端。跨版本可以比较，输入录制必须相同。目录比较只在完整 SDK 中运行，可以同时传入多个候选目录。默认只比较 CPU，`--channel gpu` 需要两侧都完成计算光追回放，`--channel dlss` 需要两侧通过 NVIDIA KHR 和 NGX 测试。

各组独立计算 RGBA 最大通道差。示例中超过 2 的像素最多允许 16 个。未设 `--max-changed` 时只生成对照。超限返回 1 并保留报告。缺少有效截图、摘要不匹配、输入录制或采集档位不同也会报错，且不生成对照页。比较用的截图只检验图像变化，软件显卡、模拟器依然在设备验收中标为待验或模拟。记录没有数字签名，汇总请使用可信来源。

## 触屏、手柄、声道

将网页游戏部署到 HTTPS，在地址末尾加 `?qualify=1&build=demo-1`。进入游戏后拖动画面、切换横竖屏、用 PlayStation 手柄操作并断开重连。点击「设备验收」，在安全音量下点「试听左 / 右」。确认游戏声和提示音在正确声道响起。仅勾选已经在真机观察到的通过项，问题项点「异常」。导出 JSON 后可拖进 Matrix.html。

报告反映特定时间点的测量和操作者确认。浏览器自动化、Wine 模拟、软件 Vulkan 与离线混音不能替代真机验收。客户端的无头检查也不能证明窗口切换、长时间游玩、驱动功耗、听感或商店签名符合发行要求。
