# 运行 Tenon

Tenon SDK 与完整游戏运行时面向 Linux x86-64，在 Ubuntu 24.04 上构建。解压后进入包含 `bin`、`lib` 和 `share` 的目录，移动时保留内部结构。运行游戏、渲染和回放无需 Bid 编译器。

## 运行库

Tenon、Steam Audio、Embree 4 和 TBB 的动态库已随包提供。系统需要 FreeType、HarfBuzz、libcurl 4 和标准 C/C++ 运行库。双后端包还需要 Vulkan 加载器，在此包中即使只选 `--backend cpu`，系统动态链接器也会加载它。独立 CPU 包完全不链接 Vulkan。

```sh
sudo apt-get install libfreetype6 libharfbuzz0b libcurl4t64 libstdc++6
# 双后端包还需要
sudo apt-get install libvulkan1
```

在桌面运行需要 SDL 支持的 X11 或 Wayland 环境。音频可接入系统的 PipeWire、PulseAudio 或 ALSA。无头模式可直接录制 WAV，无需声卡或窗口。

## 开始体验

```sh
./bin/tenon --list-devices
./bin/tenon verify --backend cpu
./bin/tenon --help
./bin/tenon --headless --backend cpu --scene share/tenon/samples/levels/Courtyard.tnm \
  --width 320 --height 180 --spp 2 -o shots/courtyard.png
./bin/tenon --scene builtin:Courier --list-clips
./bin/tenon --scene prologue --time 2.4 --width 320 --height 180 --spp 1 -o shots/actor.png
./bin/tenon --resolution 4k --upscaler temporal --render-scale 0.5 --frames 8 --plan
```

默认尝试物理 GPU 的 Vulkan KHR 光追、GPU 计算，随后可回退到 CPU。指定 `--backend nvidia`、`--backend amd` 或 `--require-gpu` 时禁止回退到软件。找不到目标设备会返回 77。使用 `./bin/tenon verify --backend nvidia` 或 `./bin/tenon verify --backend amd` 进行小尺寸实卡检查。默认包未启用需额外 SDK 的 `--upscaler dlss`。

```sh
./bin/ember-crossing --intro --lang zh
./bin/tenon play --headless --demo --backend cpu --width 320 --height 180 --fps 24 \
  --record shots/game.tnr --audio-out shots/game.wav -o shots/end.png
./bin/tenon play --headless --backend cpu --replay shots/game.tnr \
  --width 320 --height 180 --layout 7.1 --audio-out shots/surround.wav -o shots/replay.png
```

第一条是交互游戏，后两条可在服务器运行。Enter 开始或跳过序章，A/D 移动，空格跳跃，J 射击，K 冲刺，L 格挡，P 暂停，Esc 退出。更多操作见 `share/tenon/guides/game.md`。

## 写实庭院与帧调试

```sh
./bin/tenon play --game meridian --quality live --lang zh
./bin/tenon render --scene meridian --quality photo --backend cpu \
  --width 960 --height 540 --spp 16 -o shots/courtyard-photo.png
```

第一条启动《子午庭》。A / D 环绕，W / S 升降，金珠与光环重合后按空格。F3 查看统计，F6 冻结，F7 单步。第二条无需桌面，直接对静态关卡做路径追踪。用 `--inspect shots/frame.html` 可同时生成离线帧报告。示例和素材来源见 `share/tenon/guides/meridian.md`。

## 航海与设置

```sh
./bin/tenon play --game voyage --intro --save-dir saves/harbor
./bin/tenon play --settings --save-dir saves/crossing
./bin/tenon play --game showcase --intro
./bin/tenon render --scene ocean --weather storm --time 1.17 --backend cpu --quality live -o shots/storm.png
```

前两条是交互游戏，F2 打开设置。航海用 A/D 转向、空格加速、J 刹车、K 换天气、按住 L 自动领航。更多场景和控制见 `share/tenon/guides/water-weather.md`。

## 编写自己的 Bid 游戏

安装 Bid 0.5.0 和可用的 C 链接工具链后可运行下列命令。`package` 另外使用 CMake 3.28 以上版本和 Linux coreutils。

```sh
./bin/tenon init FirstLight
./bin/tenon check FirstLight
./bin/tenon run FirstLight -- --headless --demo --backend cpu --frames 12 -o shots/demo.png
./bin/tenon package FirstLight -o FirstLight-linux
./FirstLight-linux/bin/game --headless --demo --frames 12 -o shots/packaged.png
```

运行 `./bin/tenon editor FirstLight` 可打开[游戏编辑器与 Bid IDE](ide.md)，在同一窗口编辑场景、管理资源和调试游戏。

要在本机浏览器选择平台和渲染影片，可运行 `./bin/tenon studio FirstLight`。操作说明在 `share/tenon/guides/studio.md`。

跨平台打包需要带 Wasm 和 Windows 目标的 Bid 编译器以及各自的链接工具。用 `./bin/tenon doctor --target all` 检查，再用 `./bin/tenon package FirstLight --target all -o FirstLight-release` 生成三平台目录。完整选项见 `share/tenon/guides/portable.md`。

也可以用 `bid run --root share/tenon --link lib/libtenon_native.so share/tenon/main.bid -- --backend cpu -o shots/test.png` 运行启动源码。

源码指南在 `share/tenon/guides`，其中 `./build/bin/tenon` 对应此包的 `./bin/tenon`，`samples/` 对应 `share/tenon/samples/`。C 接口在 `include/tenon`。依赖声明见 `share/tenon/licenses`，字体声明随字体保留。
