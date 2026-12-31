# 游戏和过场视频

Linux 完整运行时可将游戏、回放或场景直接渲染成视频。画面从色调映射和 HUD 合成后的 RGB 缓冲区逐帧送入 FFmpeg。编码器处理不过来时会等待，模拟仍使用指定帧率，导出速度受机器性能影响。

要从编辑器导出指定关卡和镜头，打开[过场时间轴](ide-cinema.md#过场时间轴)，选好关卡后点击「导出影片」。导出游戏运行、回放或帧诊断可以使用发布工作台。

## 在浏览器导出过场

打开子午庭的 `assets/Atrium.film.json`，或在排练场选择 `assets/Rehearsal.film.json`，点击「导出影片」。先用 640 × 360、24 fps、实时光追和一秒钟的片段检查镜头。调整后可选择更高分辨率。

- 视频按每一帧的时间戳采样。即使设备无法实时播放，慢速渲染也不会延长视频。自动后端优先使用 WebGPU，实时模式可用 Wasm 软件光追。浏览器路径追踪需要 WebGPU。非零快门角度请用本机 SDK。
- WebM 使用 VP9 或 VP8，可带 Opus 音轨。MP4 使用 H.264，可带 AAC。浏览器缺少目标编码器时，面板会显示原因并保留工程下载和本机命令。没有音频轨的影片默认为无声。
- 按时间轴的音频路径读取 WAV 或 OGG。[对白、音乐、音效和环境声](soundtrack.md)按所选起点截取并与画面同步，按 48 kHz 立体声编码。网页预览与导出使用系统字体叠加字幕。需要游戏字体、脚本或完整游戏混音时，请使用 SDK。
- 浏览器使用内存保存导出结果。预计超过 200 MiB 时请分段或下载工程后执行本机命令。实际可导出的大小还受设备内存和编解码器限制。
- 编码器封装使用随编辑器离线分发的 [Mediabunny](https://mediabunny.dev/guide/writing-media-files)。依赖版本、源码地址和许可条款见 [notices.txt](../editor/ide/web/notices.txt)。

## 检查编码器

```sh
sudo sh tools/install-ubuntu.sh --video
./build/bin/tenon doctor --target video
```

也可把 `TENON_FFMPEG` 设为 FFmpeg 可执行文件的完整路径。检查会分别尝试编码两个小片段。MP4 使用 H.264 和 AAC，WebM 使用 VP9 和 Opus。命令行版本与静态库各自的编解码器配置可能不同。引擎本身和打包后的游戏都不捆绑 FFmpeg。导出视频在开发机或已安装编码器的 Linux 完整版游戏上执行。

## 一条命令导出工程

```sh
T=./build/bin/tenon
$T init build/Harbor --template voyage
$T package build/Harbor --target video -o build/voyage.mp4 -- \
  --backend cpu --quality live --width 640 --height 360 --fps 24 --frames 72
```

和其它目标一样会用发布优化编译工程。省略输出路径时写入工程下的 `build/game.mp4`。双短横线后传入游戏参数，默认使用自动演示。指定 `--replay` 可使用实机录下的输入。视频单独导出，`--target all` 仅构建可玩的平台版本。

## 录制和重拍

```sh
T=./build/bin/tenon
$T play --game crossing --intro --record build/run.tnr
$T play --game crossing --replay build/run.tnr --quality live --fps 30 \
  --width 640 --height 360 --video build/run.webm
$T play --game showcase --demo --quality live --fps 24 --no-hud -o build/tour.mp4
$T render --scene gallery --orbit 0.35 --frames 120 --fps 24 \
  --width 640 --height 360 --spp 8 --bounces 3 -o build/turntable.mp4
```

- `--video` 和 `-o` 均可指定 `.mp4` 或 `.webm`。视频自动选择无头模式。场景需要 `--frames`，游戏可根据演示或回放计算时长，指定 `--frames` 可提前结束。
- 拍摄移动物体时可加 `--shutter 180`。30 fps 对应 1/60 秒的[屏幕空间运动模糊](render-effects.md#运动模糊和快门)，默认关闭。该效果不模糊游戏 HUD 或字幕。
- 游戏有离线混音器时自动封装音频。用 `render --timeline` 渲染带音频的镜头时，也会把工程中的 WAV / Ogg 片段按[自动化曲线](soundtrack.md)混合并封装为 48 kHz 立体声。`--time` 截取时会定位到各条音轨对应的采样位置，默认随时间轴循环，`--once` 会在镜头结束后保持安静。每帧对应的边界按 48 kHz 整数采样点计算，回放最后不足一帧时补静音。可用 `--audio-out` 另存 WAV，使用新的文件名。选 `--no-audio`、没有音频轨道的纯场景或未提供混音的游戏输出无音轨视频。
- 长片可在命令前加 `TENON_VIDEO_PROGRESS=1`。引擎每成功送出一帧，就向标准错误写一行 `Tenon video frame 1`、`Tenon video frame 2` 等进度。最后一帧送出后还需等待编码器结束和混音封装，退出码为零才表示成功。
- 默认不保存中间帧。需要逐帧检查时加 `--sequence DIR`。断点续渲使用 PNG 或 PFM 序列，视频不接受 `--from-frame`。YUV 4:2:0 需要偶数尺寸，奇数宽高向右或下补一列或一行。
- 输出路径已存在时拒绝覆盖。临时视频与混音写入同一父目录中的私有目录，封装完成后发布，失败会清理本次写入的临时文件。磁盘需要容纳视频、临时音轨和封装后的成片。
