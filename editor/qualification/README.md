# Tenon · 设备验收

解压整个测试包，用浏览器打开 Matrix.html。载入本机或其他设备导出的 JSON，选择同一版本，点表格查看证据。记录只在本机处理，可以导出为单个 HTML。保留原始 JSON 便于复核。设备型号、驱动信息和错误日志可能包含本地路径，分享前请检查。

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
