# Meridian · 子午庭

穿过庭院的日光照亮了雕像背后的黄铜刻度。移动视角，让悬在眼前的金珠和远处发光的圆环重合。三道刻印点亮后，镜头会移向石像，随后回到庭院。

最后一道刻印确认后显示本局用时。计时使用每秒 60 个模拟步，暂停和结尾运镜不计时。启用存档时会同时显示历次最短用时。

## 玩一局

```sh
T=./build/bin/tenon
$T play --game meridian --quality live
```

用 **A / D** 环绕，**W / S** 抬高或降低视角，光环转为薄荷绿时按 **空格**。方向键和原有的 I 键仍然可用。按 **P** 暂停、**R** 重置、**M** 静音。

| 操作 | 鼠标或触屏 | PlayStation 手柄 |
| --- | --- | --- |
| 调整角度 | 水平拖动，距离决定快慢，松开停止 | 左摇杆横轴或十字键左右 |
| 调整高度 | 垂直拖动或滚轮微调 | 右摇杆纵轴或十字键上下 |
| 确认刻印或通关后重玩 | 轻点画面或点菱形键 | × |
| 暂停或继续 | 网页的双竖线按钮 | △ |

支持[双马达振动](ui.md#手柄振动)的手柄会在首次对准时轻振。失误、解锁和通关各有不同反馈。网页可用 `?rumble=0`，桌面可用环境变量 `TENON_RUMBLE=0` 关闭。

触屏也可以同时按住两侧的方向按钮和菱形键。全屏时点右边的菜单按钮可更改画质或退出全屏。进度条反映当前视线与目标的距离。失误后或长时间没有对准时会显示方向提示。

轻量版和网页版默认选择高画质。网页右上角可调整画质或分辨率。`game-live` 和 `game.exe` 按 **F1** 或用手柄 **L1 + Options** 进入[画面设置](live-rays.md#桌面画面设置)。较慢的设备可传 `--fx 1 --width 1920 --height 1080 --rays 640`，保留高清界面。镜头停下时继续补齐场景像素。

网页和桌面轻量版按 **F8** 可从当前视角拍一张[光追照片](photography.md)。网页版点击雕像眼睛对焦，把光圈调到 0.05，把顶部尺寸设为 1920 px 并选择 GPU · 3、16 次采样，按「重新拍摄」即可得到背景虚化的人像。WebGPU 的输出尺寸与游戏实时分辨率可以分开。

## 编辑庭院

先用 `$T init Garden --template meridian` 创建副本，再用 `$T edit Garden/assets/Atrium.tnm` 启动[关卡编辑器](editor.md)。点击雕像可调模型实例，点选 `Brass` 可以统一调整黄铜材质。游戏会控制镜头与瞄准标记，改动它们的位置后还需在游戏中验证。

`Courtyard.tgi` 保存了 20,097 个探针的静态间接光。改变太阳、天空或大型物体后，按[烘焙步骤](irradiance.md)生成新的光照文件，并更新 `Dawn` 的 `irradiance`。完整路径追踪会重新计算光线反弹，不需要这份缓存。

## 拍摄和调试

```sh
$T render --scene meridian --quality photo --backend cpu --spp 48 \
  --width 1280 --height 720 --exposure 0.31 -o shots/atrium.png
$T render --scene meridian --quality photo --width 1920 --height 1080 \
  --fov 22 --focus 3.23 --aperture 0.052 --spp 64 --exposure 0.36 -o shots/portrait.png
$T play --game meridian --headless --demo --quality live --fps 24 \
  --record shots/garden.tnr --trace shots/time.json --inspect shots/tree.json -o shots/end.png
$T play --game meridian --replay shots/garden.tnr --no-hud --quality live \
  --width 1280 --height 720 --fps 30 --supersample 2 --shutter 180 \
  --exposure 0.18 --layout stereo -o shots/garden.mp4
```

`--scene meridian` 只加载庭院。默认采用 `photo` 档，每像素 16 次采样、4 次反弹，适合离线拍摄。`--game meridian` 加入动态机关、音效和提示。演示通过相同的输入接口操控镜头，60 Hz 的 840 个逻辑步共 14 秒。影片导出需要 [FFmpeg](video.md)。回放只记录操作，拍摄时可以更改画质、输出尺寸和帧率。

### 用一帧定位材质和运动

下面的命令复现[帧检查器](debugging.md)截图。运行后双击 `shots/inspect.html`，按 **6** 切换到运动通道。拾取点 (391, 198) 在雕像表面，右侧能看到该位置的粗糙度和以像素计的运动向量。下方图表保留 12 帧的分阶段计时，`shots/trace.json` 可导入 Perfetto。

```sh
$T play --game meridian --headless --demo --quality live --backend cpu \
  --fps 30 --frames 12 --width 896 --height 504 --tone filmic --exposure 0.18 \
  --shutter 180 --pick 391,198 --no-hud --no-audio \
  --inspect shots/inspect.html --trace shots/trace.json -o shots/frame.png
```

## 改成自己的游戏

```sh
$T init build/Garden --template meridian
$T check build/Garden --target all
$T package build/Garden --target all -o build/Garden-release
$T package build/Garden --target web -o build/Garden.html
$T package build/Garden --target video -o build/Garden.mp4 -- --quality live --fps 24
```

- [Atrium.tnm](../samples/meridian/assets/Atrium.tnm) 定义相机、HDR 天空、日光、区域灯和场景。墙柱共享一组混凝土贴图，蕨叶使用独立的透明遮罩。
- [alignment.bid](../samples/meridian/alignment.bid) 用空间中的点到直线距离判定对齐。修改 `turns`、`levels` 和 `arc` 可以设计新的刻印位置。
- [mechanism.bid](../samples/meridian/mechanism.bid) 控制机关和材质发光。[panel.bid](../samples/meridian/panel.bid) 提供中英文提示和触控布局。[sound.bid](../samples/meridian/sound.bid) 混合环境声、碰撞声和钟声。
- [tenon.assets](../samples/meridian/tenon.assets) 只保留游戏使用的共享资源。新建项目通过 `player.launch_configured` 开启胶片色调和 4 倍各向异性过滤。完整版默认 640 × 360。显式尺寸与 `--tone` 优先。轻量版由宿主选择显示尺寸，使用[实时光追](live-rays.md)。

## 美术素材

庭院和机关由 Tenon 实体组合。模型、材质和 HDR 环境来自 [Poly Haven 的 CC0 资源库](https://polyhaven.com/license)，使用 1K 版本。[署名文件](../samples/meridian/assets/CREDITS.txt) 随工程和发布包提供。

| 资源 | 作者 |
| --- | --- |
| [Marble Bust 01](https://polyhaven.com/a/marble_bust_01) | Rico Cilliers |
| [Fern 02](https://polyhaven.com/a/fern_02) | Rico Cilliers、Rob Tuytel |
| [Forest Slope](https://polyhaven.com/a/forest_slope) | Andreas Mischok |
| [Concrete Wall 007](https://polyhaven.com/a/concrete_wall_007) | Charlotte Baglioni、Dario Barresi、Rico Cilliers |
| [Mossy Cobblestone](https://polyhaven.com/a/mossy_cobblestone) | Sơn Nguyễn |
| [Rusty Metal 02](https://polyhaven.com/a/rusty_metal_02) | Rob Tuytel |
