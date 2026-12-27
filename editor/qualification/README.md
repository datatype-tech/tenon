# Tenon · 设备验收

解压整个测试包，用浏览器打开 Matrix.html。载入本机或其他设备导出的 JSON，选择同一版本，点表格查看证据。记录只在本机处理，可以导出为单个 HTML。保留原始 JSON 便于复核。设备型号、驱动信息和错误日志可能包含本地路径，分享前请检查。

## 桌面客户端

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

## 触屏、手柄、声道

将网页游戏部署到 HTTPS，在地址末尾加 `?qualify=1&build=demo-1`。进入游戏后拖动画面、切换横竖屏、用 PlayStation 手柄操作并断开重连。点击「设备验收」，在安全音量下点「试听左 / 右」。确认游戏声和提示音在正确声道响起。仅勾选已经在真机观察到的通过项，问题项点「异常」。导出 JSON 后可拖进 Matrix.html。

报告反映特定时间点的测量和操作者确认。浏览器自动化、Wine 模拟、软件 Vulkan 与离线混音不能替代真机验收。客户端的无头检查也不能证明窗口切换、长时间游玩、驱动功耗、听感或商店签名符合发行要求。
