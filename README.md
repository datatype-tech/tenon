# Tenon

[Tenon 游戏编辑器与 Bid IDE](guides/ide.md) · [0.4.0 更新记录](CHANGELOG.md) · [工程升级与兼容](guides/compatibility.md) · [生产验收清单](guides/production.md)

Tenon 是用 [Bid](https://github.com/datatype-tech/bid) 开发的树形游戏引擎。`Game` 是根实体，嵌套的实体组成世界。同一套 Bid 游戏源码可构建成网页游戏、Windows x86-64、Linux x86-64 和 [Linux ARM64](guides/arm64.md) 游戏。完整 Linux 运行时还可无头出图、导出过场动画和离线混音。

[main.bid](main.bid) 只有一行启动调用。世界、游戏循环、动画、特效、混音、CPU 着色与重建由 Bid 实现。`native/` 通过 `bid-bind`、`std.native` 和 C ABI 接入底层库。WebAssembly、Windows 和 Linux 轻量播放器共用 Bid 游戏循环，平台适配和资源解码在 `portable/`。网页通过 WebGPU 运行 WGSL 计算着色器，桌面轻量版运行同一份代码编译出的 Vulkan SPIR-V。场景可见性、反射与阴影均由光线求交计算。每个项目源码文件最多 200 行，构建时自动检查。

## 安装与试玩

[下载安装助手](https://code.simalth.me:8080/setup.html) · [十三个网页示例](https://code.simalth.me:8080/) · [渲染画廊](https://code.simalth.me:8080/gallery.html)

[安装助手](guides/setup.md)支持中英文、选择目录、检测 Bid SDK、按组件安装和[原目录升级](guides/setup.md#升级与移除)。当前提供未签名的 Windows x64、Linux x64 候选版。Windows 的编辑器和游戏可直接运行，引擎命令行与 Bid 需要 x64 WSL。无需安装也能[在浏览器中试玩](guides/preview.md)。

开发者可用[DLSS 适配器构建工具](tools/adapter/README.md)在 Windows x64 或 Linux x86-64 上选取自备的 NVIDIA SDK，输入自己的项目 ID 后生成本机模块。通过[游戏库设备检查](guides/live-dlss.md#在游戏库检查设备)核对可用档位。普通模式无需适配器。

[网页项目库](https://code.simalth.me:8080/editor/)和便携编辑器支持中英文模板选择、项目搜索、16 个内置工程与 ZIP 交换。点游戏卡片的「编辑」可以从试玩直接打开对应工程。[浏览器试玩](guides/ide-workspace.md#独立部署演示)使用预编译的 Bid 脚本。

[《熔核》](guides/flux.md)用三波无人机演示飞弹、群体伤害和护盾。可以[试玩](https://code.simalth.me:8080/play/flux/)或[打开技能工程](https://code.simalth.me:8080/editor/?template=flux)。

[《环跃》](guides/relay.md)把刚体物理和跨区加载放进了九环竞速。可以[直接试玩](https://code.simalth.me:8080/play/relay/)，也可以[在网页编辑器里改赛道](https://code.simalth.me:8080/editor/?template=relay)。

## 子午庭 · 写实光照与视差解谜

[![Tenon 引擎渲染的子午庭。大理石雕像、受光的黄铜刻度和林间庭院。](guides/media/meridian.png)](guides/meridian.md)

*引擎直接输出，1280 × 720，CPU 路径追踪，每像素 48 次采样。操作方法、复现命令和 CC0 素材来源见[示例说明](guides/meridian.md)。*

[《子午庭》](guides/meridian.md) 将 HDR 林间天光、大理石雕像、黄铜装置和蕨类植物放在同一个可玩的场景中。用 A / D 环绕、W / S 升降，金珠对准光环后按空格。项目包含可编辑的关卡和 Bid 游戏代码。

```sh
./bin/tenon play --game meridian --quality live
./bin/tenon render --scene meridian --quality photo -o atrium.png
./bin/tenon init Garden --template meridian
./bin/tenon editor Garden
```

[打开网页编辑器](https://code.simalth.me:8080/editor/) 可以编辑场景、资源和 Bid。点击工程名可创建「序厅」或「排练场」、导入项目 ZIP 或复制子午庭。F5 使用当前资源和内置脚本，Ctrl F5 单独试玩关卡。下载工程 ZIP 后用本机 SDK 编译你修改过的脚本。

用浏览器打开终端显示的本机地址，在[项目编辑器](guides/ide.md)内编辑场景和 Bid、[设计游戏界面](guides/hud.md)、管理资源，按 F5 运行或选择「导出」。用 `./bin/tenon editor --desktop` 打开[本地项目工作区](guides/ide.md#从桌面进入本地项目)，或用 `./bin/tenon editor --projects ~/Games` 浏览已有工程。也可以直接运行 `./bin/tenon edit Garden/assets/Atrium.tnm` 打开关卡，或用 `./bin/tenon package Garden --target web -o Garden.html` 生成可双击运行的网页。

打开「子午庭」的 `assets/Atrium.film.json`，在[时间轴](guides/ide-cinema.md#过场时间轴)拖动镜头或灯光关键帧，选择「导出影片」。网页版可在本机用 WebCodecs 编码 MP4 或 WebM，SDK 版使用 FFmpeg。想编辑带角色的动作片段，可以打开「排练场」的 `assets/Rehearsal.film.json`。

[便携编辑器](guides/offline-editor.md)把编辑器和示例打包成一个程序，支持 Windows x64、Linux x64 与 Linux ARM64。修改自定义脚本后请使用 Linux SDK 编译。

## 先运行

下载运行包的用户解压后进入包目录。无需安装 Bid 即可运行示例。依赖和目录布局见[独立运行说明](guides/runtime.md)。

```sh
./bin/tenon --list-devices
./bin/tenon verify --backend cpu
./bin/tenon --backend cpu --scene gallery --width 320 --height 180 --spp 2 -o gallery.png
./bin/tenon play --game showcase
./bin/tenon play --game voyage --intro --save-dir saves/voyage
./bin/ember-crossing --intro
```

最后三条需要桌面。无显示器的服务器可以用下面的命令完成一局，保存通关画面、输入记录和耳机音轨。

```sh
./bin/tenon play --headless --backend cpu --demo --lang zh --width 320 --height 180 \
  --record shots/run.tnr --audio-out shots/mix.wav -o shots/end.png
```

## 从源码构建

Ubuntu 24.04 需要带目标平台支持的 [Bid 0.5.0](https://github.com/datatype-tech/bid/blob/e3975ce475c93dc01b88645ce2457bebaa565bdb/docs/targets.md)。将 `bid` 加入 PATH，`bid-bind` 放在其旁边或 PATH 中。首次配置会下载并校验[固定版本的依赖](cmake/Sources.cmake)。

```sh
sudo sh tools/install-ubuntu.sh
bid check .
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 2
ctest --test-dir build --output-on-failure --parallel 2
./build/bin/tenon --help
```

构建网页或 Windows 游戏时，安装脚本加 `--portable`，可用 `./build/bin/tenon doctor --target all` 检查编译器和链接器。只需要 CPU 时，安装脚本加 `--cpu-only`，配置命令加 `-DTENON_VULKAN=OFF`。这种构建不需要 Vulkan 加载器、显卡驱动或着色器编译工具。

默认的网格简化、地形选块与缝合、CPU 实时着色、完整 CPU 光追、表面探针和显示编码由 Bid 实现。`--gi radiance` 可在完整运行时调用基于 Embree 的两级世界空间光照缓存。`-DTENON_NATIVE_PREVIEW=ON` 可选编译 C++ 加速版本，用于网格、地形、实时预览、间接光探针、水面与天气合成和 RGB 转换。两种构建的场景、动画、游戏逻辑、完整 CPU 路径追踪和时域重建均使用相同的 Bid 代码。

## 写一个游戏

```sh
./build/bin/tenon init build/FirstLight
./build/bin/tenon check build/FirstLight
./build/bin/tenon run build/FirstLight -- --headless --demo --backend cpu --frames 12 -o build/lamp.png
./build/bin/tenon package build/FirstLight -o build/FirstLight-linux
```

编辑 `build/FirstLight/game.bid` 即可更改灯笼的外观、运动和输入。加 `--template crossing` 可从动作游戏《烬渡》开始，`--template voyage` 提供航海游戏《逐潮》，`--template showcase` 可以在[交互展厅](guides/showcase.md)里调整天气、播放速度和镜头。`package` 生成包含 `bin/game`、资源和动态库的目录。项目和安装步骤见[开发指南](guides/development.md)。

## 一次打包三个平台

运行 `./build/bin/tenon studio 工程目录`，在浏览器中打开[发布工作台](guides/studio.md)。可编辑关卡、检查工具、构建网页和桌面压缩包、渲染影片、试玩并下载历史版本。以下命令适合脚本和持续集成。

```sh
T=./build/bin/tenon
$T doctor --target all
$T init build/Harbor --template voyage
$T check build/Harbor --target all
$T package build/Harbor --target all -o build/Harbor-release
$T package build/Harbor --target web -o build/Harbor.html
```

生成的 `linux/bin/game` 提供完整 Linux 渲染器，`linux/bin/game-live` 和 `windows/game.exe` 提供轻量播放器。`web/` 包含入口页面、Wasm 模块和浏览器宿主。目录版可在本机回环地址预览，公网用 HTTPS 启用 WebGPU。单文件 `Harbor.html` 可直接双击离线试玩。网页右上角可调画质和语言，F3 打开帧调试器，F8 进入[光追摄影](guides/photography.md)。Windows 和 Linux 轻量游戏也支持 F8 拍照。各平台依赖、配置、存档和画质选项见[发布指南](guides/portable.md)。

## 导出视频

```sh
T=./build/bin/tenon
$T doctor --target video
$T package build/Harbor --target video -o build/voyage.mp4 -- --quality live --fps 24
$T play --game crossing --demo --quality live --fps 24 --video build/ember.webm
```

Linux 完整版可将最终画面和游戏混音直接送入 FFmpeg。用 `--replay` 重拍一局，或用 `render --frames 120 -o build/scene.mp4` 导出场景。安装与输出选项见[视频导出](guides/video.md)。

### 保存原片

Linux 完整渲染器和游戏可以加 `--save-film shots/first.exr`。运行 `tenon film shots/first.exr --tone filmic --exposure 0.3 -o shots/look.png`，即可用[多通道原片](guides/film.md)调整降噪和调色。

## 选择路径

- [设备验收](guides/production.md#设备验收记录)可用 `tenon qualify` 采集原生客户端和显卡检查结果，导入浏览器记录，导出离线矩阵。
- [制作能力与发版检查](guides/production.md)列出当前引擎能力、尚待补齐的功能和真机验收步骤。
- [离线烘焙间接光](guides/irradiance.md)介绍如何用 `tenon bake` 预计算静态场景的漫反射，给网页、桌面和实时预览共用。
- [安装包与签名](guides/installers.md)用 `tenon ship` 从现有发布目录生成 x64 MSI、DEB 及可签名的 SHA-256 清单。
- [自动分区与远景](guides/partition.md)把整份静态场景划成区域，生成简化 GLB，在编辑器对比各区的材质和几何。
- [《林廊》](guides/cloister.md)展示五个区域的分块流送、远景替换和预加载。用 `tenon init Gallery --template cloister` 创建项目。
- [《余晖》](guides/optics.md)演示玻璃的折射、体吸收和交互镜头。用 `tenon init Studio --template optics` 创建项目。
- [联机游戏](guides/networking.md)提供本地房间服务和跨端信标示例。用 `tenon init Yard --template coop` 创建项目。
- [浏览器多线程](guides/web-workers.md)支持分行光追和分块摄影，普通网页和单文件 HTML 保留单线程入口。
- [网页模板和字体](guides/web-template.md)说明如何自定义播放器外框和导入 HUD 字体。
- [实时光追](guides/live-rays.md)包括采样宽度、静止细化、画面滤镜与帧检查。开发者可在 [Graphics](guides/upscaling.md) 设置抗锯齿和 DLSS 权限。
- [组合预制体与引用图](guides/prefabs.md)保留关卡覆盖，支持逐层更新和拆分。[资源包](guides/prefabs.md#跨工程资源包)可携带场景、依赖与合并历史跨项目使用。配置[增量导入](guides/imports.md)后，构建会检查源模型、缓冲和贴图，只刷新受影响的产物。
- [贴图流送](guides/mip-streaming.md)用 `tenon mipmap` 生成贴图层级，按投影大小和预算分块读取。`--tiles` 支持按 UV 区域加载高清瓦片、局部回收和断网时保留低清层。
- [静态模型分页](guides/virtual-mesh.md)用 `tenon cluster` 构建层次网格并限制解码内存。
- [关卡编辑器](guides/editor.md)支持在浏览器中拾取物体、拖动三轴控制柄、修改材质与灯光、光追预览、撤销和保存。
- [调试与分析](guides/debugging.md)介绍 F3 帧统计、F6 冻结、F7 单步、像素拾取、场景树和性能记录。用 `--inspect frame.html` 生成可点击的离线检查报告。工作台的“帧分析”可以比较网页和桌面记录，`tenon frames a.json b.json -o compare.html` 会把两份数据和分析工具打包到同一页。
- [性能与复现](guides/performance.md)提供实测帧耗时、对照设置和画质开关。
- [渲染与捕获](guides/rendering.md)介绍离屏帧、PNG、线性 PFM、七个辅助通道、连续帧、采样、光追与窗口。默认优先物理 GPU 的 Vulkan KHR 光追，其次 Vulkan Compute，最后是 CPU 和 Embree 4。`--backend nvidia` 与 `--backend amd` 严格限定厂商。
- [UE5 工作流对照](guides/engine-comparison.md)按制作环节列出当前功能、验证方法和缺口，发布时参照[验收清单](guides/production.md)。
- [重建与 DLSS](guides/upscaling.md)介绍 1K 到 8K 预设、内部比例、空间重建、时域抗锯齿与运动向量。[完整 Linux 客户端](guides/dlss.md)和 [Windows、Linux Live](guides/live-dlss.md) 可使用独立构建的 NVIDIA NGX 适配器，两个 Linux 客户端可以共用同一份模块。默认包不含厂商 SDK，强制请求不可用时返回 77。
- [创建场景](guides/scenes.md)涵盖 TML、glTF 2.0、材质贴图、模型库、细节等级与多角色动画。
- [山道与细节加载](guides/detail.md)演示 `--scene ridge`、`--detail-px`、地形分页、天气和静态 glTF 快照。
- [雕刻地形和第一人称试玩](guides/landscape.md)从 `beacon` 模板开始，铺设海岛步道、布置树木和礁石、检查水线与导航，点选地面试玩。[地形通行工具](guides/terrain-navigation.md)可测量三维路线、生成漫游场景，游戏中能局部更新坡度和净空。
- [导航与小队避让](guides/navigation.md)支持在编辑器内从场景碰撞体生成行走面、导入 glTF 导航面、检查多层路线、按预算寻路和分层避让。
- [动画状态机](guides/motion.md)可从 glTF 动作片段创建状态图，在项目内调整过渡、光追预览混合姿势、导出输入记录，也能生成离线编辑页。
- [物理资产编辑器](guides/physics.md)支持刚体、关节限位、驱动与断裂，能从 glTF 骨架生成胶囊体。排练场按 K 查看角色倒地并恢复。
- [动作匹配](guides/matching.md)演示用关节位置、速度和轨迹检索动作，支持在排练场里比较匹配结果和动画图。
- [声音、动画和物理](guides/audio-animation.md)介绍 3D 音源、Steam Audio、骨骼与表情、时间线、Jolt、布料、毛发和粒子。
- [界面与图片](guides/ui.md)包含布局、焦点、字体、中英文输入与撤销、图集、九宫格和逐帧动画。
- [镜头和过场动画](guides/cinematics.md)介绍关键帧、镜头跟随、调色、剪辑、动作混合、录音驱动的口型、表情、分页字幕、事件与分支对白。
- [水体与天气](guides/water-weather.md)介绍海洋、浮力、河流、瀑布、爆浆、昼夜、体积光、风雨雪及航海游戏《逐潮》。
- [技能系统](guides/abilities.md)介绍属性、持续效果、行为树联动和实机调试。
- [《烬渡》](guides/game.md)列出操作、回放和视频导出方法。

旧版本保存在[归档分支](https://github.com/datatype-tech/tenon/tree/archive/main-2026-12-26)。当前引擎独立实现。需要加载旧版生命周期库的程序可单独构建 [ABI v1 兼容层](guides/compatibility.md)。完整旧工程和 TenonScript 运行时仍需归档版本。设计资料见 [Tenon 官网](https://tenonengine.com/)。
