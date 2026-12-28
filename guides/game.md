# 烬渡 · Ember Crossing

一个用 Bid 写成的横向 3D 动作游戏。`samples/game` 内有角色、战斗、场地、特效、声音、菜单和界面代码。桌面版与无头版本都使用固定的 60 Hz 游戏循环。

## 开始游戏

在 Linux 桌面选择以下任意一个入口。解压安装包后把 `./build/bin/` 换为 `./bin/`。

```sh
./build/bin/ember-crossing
./build/bin/tenon play --intro --lang zh --layout headphones
```

`--intro` 播放 10 秒序章。P 暂停或继续，Enter 或空格可以跳过。序章有中英文字幕和音效，计时和敌人会在正式开局后启动。

在 90 秒内收集六枚信标、击败最后的守门者，再落到终点地面。跳过断桥时可以冲刺。炮击警告标出落点，及时移动即可避开。面向来袭方向格挡会消耗能量，松开后能量恢复。落下断桥会扣生命并从最近检查点返回。第三、第五枚信标各能回复一点生命。结算分数包括信标、击破、剩余生命和剩余时间。

| 操作 | 键盘与鼠标 | 手柄 |
| --- | --- | --- |
| 菜单选择 | 上下方向、Tab、鼠标 | 十字键上下 |
| 确认 / 继续 | Enter、空格、点击按钮 | Start 或下方按钮 |
| 左右行走 | A/D、左右方向 | 左摇杆 X、十字键左右 |
| 跳跃 | 空格、W、上方向 | 下方按钮 |
| 上下瞄准 | I / S | 右摇杆 Y |
| 发射 | J、鼠标左键 | 左侧按钮、右扳机 |
| 冲刺 | K、左 Shift | 右肩键 |
| 格挡 | L、鼠标右键 | 右侧按钮、左扳机 |
| 暂停 / 继续 | P、Enter | 上方按钮、Start |
| 重新开始 | R | 菜单中确认 |
| 打开设置 | F2 或点击设置 | 菜单内选择设置 |
| 静音 / 退出 | M、Esc | 菜单内切换声音 |

`--lang zh` 和 `--lang en` 选择语言。`--no-hud` 关闭界面，`--mute` 静音，`--no-audio` 关闭音频设备。`--layout` 可选 `headphones`、`stereo`、`5.1`、`7.1`，细节见[声音与动画](audio-animation.md)。

## 设置与最佳成绩

```sh
./build/bin/tenon play --settings --save-dir saves/ember
./build/bin/tenon play --game voyage --intro --save-dir saves/harbor
```

F2 打开面板，方向键选择音量、天气、语言和镜头震动。左右键调整，鼠标可直接拖动音量。按 Esc 返回，面板开启时暂停游戏逻辑。指定 `--save-dir` 后，关闭面板会将设置写入 `settings.json`。两个游戏分别在 `crossing.json` 和 `voyage.json` 保存最高分与最短用时。回放带有初始设置，兼容旧版输入记录。浏览器存储选项见[发布指南](portable.md)。跨版本升级与回退见[存档迁移](saves.md)。《逐潮》的航标、加速和自动领航见[水体与天气](water-weather.md)。

## 无头通关与回放

```sh
./build/bin/tenon play --headless --demo --backend cpu --fps 24 --width 320 --height 180 \
  --record build/ember.tnr --audio-out build/ember.wav -o build/finish.png
./build/bin/tenon play --headless --backend cpu --replay build/ember.tnr --fps 60 \
  --width 320 --height 180 --audio-out build/replay.wav -o build/replay.png
cmp build/finish.png build/replay.png
cmp build/ember.wav build/replay.wav
```

`--demo` 由 `pilot.bid` 发出普通输入，默认模拟 14 秒。加 `--intro` 时总时长为 24 秒，回放文件也会记住序章开关。`--record` 也能记录手动游戏。`.tnr` 只保存输入，要求与游戏规则兼容。`--replay` 与 `--demo`、`--record` 互斥。录制输入与写音频是两个独立开关。

从回放途中接手游戏可用 `./build/bin/tenon play --resume build/ember.tnr --resume-tick 300 --record build/new.tnr`。此例从第五秒继续操作，原记录保留。省略 `--resume-tick` 会从记录末尾继续。更多说明见[跨平台进度恢复](portable.md)。

直接生成视频可用 `tenon play --demo --quality live --video run.mp4`，见[视频导出](video.md)。不请求逐帧导出时，无头模式会跳过不需要的图像绘制，仍处理固定步模拟和声音。启用历史混合、时域重建或 `--sequence` 时会绘制所需的中间帧。下列命令只录制前三秒，先小尺寸确认效果。

```sh
./build/bin/tenon play --headless --demo --backend cpu --fps 24 --frames 72 \
  --width 320 --height 180 --ssaa 2 --spp 1 --bounces 0 --lod 1 --sampling stable \
  --sequence build/movie --audio-out build/mix.wav -o build/frame.png
ffmpeg -framerate 24 -i build/movie/frame_%06d.png -i build/mix.wav \
  -c:v libx264 -crf 12 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart build/game.mp4
```

FFmpeg 仅用于外部封装视频，运行游戏和导出 PNG、WAV 不依赖它。完整演示可在 24 fps 下指定 `--frames 336`，包含序章使用 `--intro --frames 576`。

## 性能与画质

游戏默认 320 × 180、每像素一次采样、零次间接反弹，窗口可以放大。无帧数上限的窗口默认选 `--quality auto`，CPU 开启实时预览路径。无头拍摄默认使用完整路径。`--quality trace` 可强制完整路径，`--quality live` 可显式请求 CPU 预览。

实时预览使用单条主射线、主光源阴影、简化的光照和投影粒子。支持五种材质贴图和透明遮罩。完整光线反弹、反射距离和辅助通道的测量请用 `trace`。额外采样、透射、景深、导出辅助通道或时域重建等设置会绕过快速路径。低配置桌面可尝试 `--backend cpu --width 256 --height 144 --lod 2`。实际帧率取决于设备和场景。
