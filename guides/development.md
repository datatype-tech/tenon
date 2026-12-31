# 开发和验证

## 创建、运行和打包项目

要在本机浏览器操作，建好项目后用 `./build/bin/tenon studio build/FirstLight` 打开[发布工作台](studio.md)。

以下命令从引擎源码根目录执行。已安装的 SDK 使用 `./bin/tenon`。工程目录可以包含空格或中文。`init` 需要空目录或尚不存在的目录。

```sh
./build/bin/tenon init build/FirstLight
./build/bin/tenon check build/FirstLight
./build/bin/tenon build build/FirstLight --release
./build/bin/tenon run build/FirstLight -- --headless --demo --backend cpu --frames 12 -o build/test.png
./build/bin/tenon init build/Crossing --template crossing
./build/bin/tenon package build/Crossing -o build/Crossing-linux
./build/Crossing-linux/bin/game --headless --demo --intro --backend cpu -o build/end.png
```

- `meridian` 提供[《子午庭》](meridian.md)的完整关卡、视差谜题和环境照明。模板的共享依赖在 `tenon.assets` 中列出。
- `showcase` 提供九个可切换的三维场景，`game/` 目录里有交互面板、镜头和声音代码。过场保存在 `assets/Watch.json`，见[交互展厅](showcase.md)。
- `motion` 提供角色、舞台、可编辑的动作状态图和 Bid 控制逻辑，详见[排练场](ide-cinema.md#在游戏里试动作)。
- 用[技能编辑器](abilities.md)创建角色属性和技能，接入行为树。运行玩法测试时加入 `game.abilities`、`game.ability_replay` 和 `editor.ide_abilities`。
- `starter` 含一盏可以移动和跳跃的灯笼，修改 `game.bid` 即可。`crossing` 将《烬渡》的 Bid 游戏模块复制到 `game/`。入口只负责调用 `tenon.engine.app.player.launch`。
- `check` 和 `build` 调用 PATH 中的 `bid`，也可以设置 `BID` 指向编译器。`run` 先构建再运行，`--` 后的参数原样传给游戏。相对输出路径基于调用时的工作目录。
- `bid.mod` 通过 `.tenon/sdk` 引用引擎。编译前会刷新链接，工程本身可以移动。提交游戏项目时保留 `bid.mod` 和游戏源码，忽略 `.tenon/` 与 `build/`。
- `build` 生成工程的 `build/game`，默认使用 `-O0`，`--release` 使用 `-O2`。开发产物直接链接本地 SDK。准备分发时用 `package` 自动构建发布版并复制游戏、原生库、内置资源和上游声明。默认目录是游戏工程下的 `build/package`。已存在的目标不会被覆盖。
- 自定义数据放在工程的 `assets/`，用 `import("tenon.engine.assets.library").project()` 定位。该目录中的所有文件都会打包，请只放准备分发的内容，去掉符号链接。游戏在打包后可脱离工程目录、SDK 和 Bid 编译器运行。Linux 系统运行库见[运行说明](runtime.md)。

## 可视化编辑

用 `./build/bin/tenon edit Garden/assets/Atrium.tnm` 打开本地[关卡编辑器](editor.md)。保存后用 `run` 运行游戏，或者重新打包。单独输出的 HTML 游戏已嵌入资源，不会自动读取开发目录中的改动。

## 构建其他平台

主机安装脚本支持 `--portable`，同时支持 `--cpu-only`。Web、Windows 和 Linux 轻量版的独立构建路径以及浏览器调试选项见[发布指南](portable.md)。例如用 `voyage` 初始化《逐潮》后可以直接修改 `game/course.bid` 和 `assets/Intro.json`。

```sh
./build/bin/tenon doctor --target all
./build/bin/tenon init build/Harbor --template voyage
./build/bin/tenon build build/Harbor --target web --release
./build/bin/tenon package build/Harbor --target all -o build/Harbor-release
```

`--target` 也适用于 `check` 和 `run`。`run` 每次运行单一目标。Linux 完整版使用 SDL3 和本地渲染库。轻量目标将同一份 Bid 游戏编译为 Wasm 或本机目标文件，再连接共享的平台适配层。构建期间无需改写工程源码。

## 代码结构

[main.bid](../main.bid) 只调用 `engine.app.startup.start()`。项目源码每个文件最多 200 行，CMake 在构建和测试时检查。第三方库、辅助生成物和编译产物放在构建目录中。

| 目录 | 职责 |
| --- | --- |
| `engine/app`、`engine/project` | 命令行、上下文生命周期、项目工具和独立游戏入口 |
| `engine/core`、`engine/tml` | 实体树、代际句柄、名称索引、缓存变换、关卡解析和局部编辑 |
| `engine/assets`、`engine/animation`、`engine/cinematic` | 导入、实例、贴图层级、角色和镜头时间线 |
| `engine/gameplay`、`engine/platform`、`engine/ui` | 60 Hz 模拟、行为接口、输入映射、回放、布局与控件 |
| `engine/audio`、`engine/physics`、`engine/effects` | 混音与空间声、Jolt 世界、布料、毛发、粒子 |
| `engine/fluid`、`engine/weather` | 波谱、浅水、粒子流体、表面网格、水面光学和天气 |
| `engine/navigation` | 有权代价网格、净空、分步 A* 和路径简化 |
| `engine/portable`、`portable` | 轻量播放器、平台适配、GL 着色器、资源打包与交叉编译 |
| `engine/render` | 相机、场景、几何体、材质、光源、捕获、滤波、重建、显示 |
| `engine/render/cpu`、`engine/render/compute` | Bid 路径积分和快速预览、计算管线的 BVH 构建 |
| `native` | 头文件、绑定描述和生成的 Bid 模块。C/C++ 负责外部库调用、缓冲区和句柄 |
| `native/render/vulkan`、`shaders` | Vulkan 资源、设备、管线提交和 GPU 着色器 |
| `templates`、`samples`、`tests` | 工程模板、可玩游戏、关卡、模型和回归测试 |

## 构建依赖

Ubuntu 24.04 x86-64 需要 CMake 3.28 以上版本、Ninja、C17/C++17 工具链、[Bid](https://github.com/datatype-tech/bid) 0.5.0 和 `bid-bind`。本机标准库和工具链说明见 Bid 发行包的 `docs/`，特别是 `native.md` 和 `native-bind.md`。Linux 开发包见[安装脚本](../tools/install-ubuntu.sh)。

```sh
sudo sh tools/install-ubuntu.sh
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 2
cmake --install build --prefix "$PWD/build/runtime"
./build/runtime/bin/tenon --list-devices
```

CPU 专用配置可以独立构建。

```sh
sudo sh tools/install-ubuntu.sh --cpu-only
cmake -S . -B build-cpu -G Ninja -DCMAKE_BUILD_TYPE=Release -DTENON_VULKAN=OFF
cmake --build build-cpu --parallel 2
ctest --test-dir build-cpu --output-on-failure --parallel 2
```

| 依赖 | 版本或提交 | 用途 |
| --- | --- | --- |
| SDL3 | 3.4.22 | 窗口、键鼠、手柄、音频设备与采样格式转换 |
| Steam Audio | 4.8.1 | 耳机 HRTF 与扬声器布局的空间声处理 |
| Jolt Physics | 5.7.0 | 刚体、碰撞与射线查询，C++17 适配器 |
| stb | 2186693 | 纹理解码、PNG 输出、Vorbis 解码 |
| cgltf | `85cd6238` | glTF 和 GLB 数据、访问器、动画通道、EXT/KHR meshopt 元数据 |
| meshoptimizer | 1.3 | 压缩几何、索引和动画缓存，跨端解码 |
| Vulkan-Headers | vulkan-sdk-1.4.370.0 | Vulkan KHR 和 Compute，CPU 包跳过 |

首次准备编译器也可以执行 `python3 tools/setup_dependencies.py --jobs 2`。需要 Git、curl、CMake、Ninja、LLVM 18 开发包与编译器。使用 Ubuntu 24.04 时加 `--system --portable --video` 可以一并安装所需系统包。脚本使用 [依赖清单](../tools/dependencies.json)，检出指定提交的 Bid 并构建 `bid` 和 `bid-bind`，结束时会打印 PATH 命令。使用独立的 `build-deps/` 缓存，支持 `--archives-only` 和 `--offline`，已验证的压缩包可直接用于 CMake。GitHub 托管的 Ubuntu 运行器默认安装所需系统包，通过 GITHUB_PATH 提供编译器。自托管机器默认不修改系统。

需要给旧程序提供独立运行库时，见 [ABI v1](compatibility.md)。普通游戏使用默认的完整构建。

首次配置在 `build/downloads/` 缓存压缩包，按 [Sources.cmake](../cmake/Sources.cmake) 验证 SHA-256，在 `build/_deps/` 展开。Embree 4、TBB、FreeType、HarfBuzz 使用系统开发包。双后端另需 Vulkan 加载器、glslang 和 SPIR-V Tools。安装包的上游声明在 `share/tenon/licenses`，字体声明位于相邻的字体目录。

## 原生边界

修改 `native/<模块>.h` 和 `native/<模块>.bind` 后再生成绑定。构建会逐个比较生成的 Bid 文件，并编译 `bid-bind --verify` 产生的签名断言。ABI 传递标量、字符串和整数句柄。优先用 Bid 实现策略、状态和算法，外部库的指针、资源与结构体保留在适配层。

```sh
cmake --build build --target tenon_update_bindings
bid check .
cmake --build build --parallel 2
bid run . --link build/lib/libtenon_native.so -- --backend cpu --width 96 --height 54 -o build/check.png
```

`Capture.render` 同步世界与几何体，提交灯光和粒子，追踪并重建线性图像。成功后才记录上一帧的变换和顶点。切换镜头时调用 `native.render.reset_history(id)`。自建会话先关闭重建提供器，再释放场景和帧句柄。`engine/app/context.bid` 负责命令行与独立游戏的共同清理流程。

## 测试

```sh
cmake -P cmake/SourceLimits.cmake
ctest --test-dir build --output-on-failure --parallel 2
VK_INSTANCE_LAYERS=VK_LAYER_KHRONOS_validation ctest --test-dir build -L vulkan --output-on-failure
```

跨平台测试另需 Python、Node.js、可用的 Chromium 内核浏览器、Wine 和交叉编译依赖。配置加 `-DTENON_PORTABLE_TESTS=ON` 即可运行以下检查。软件 GL 与原生显卡可能有差异。

```sh
TENON_TEST_RENDERER=gpu ctest --test-dir build -R '^portable[.]' --output-on-failure
TENON_TEST_RENDERER=software ctest --test-dir build -R '^portable[.]' --output-on-failure
```

测试清除桌面环境变量。CPU 命令行用例还指定无效 ICD。Xvfb、xauth 和虚拟 SDL 设备用于窗口、输入和音频测试。缺少对应设备时，Vulkan 用例按返回码 77 跳过，查看日志以区分跳过与实际执行。浮点渲染按误差比较，固定时钟的游戏回放比对最终 PNG 和 WAV。安装、移动和启动测试会检查实际动态库路径。
