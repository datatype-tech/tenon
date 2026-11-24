# Tenon

Tenon 是面向现代 3D 游戏引擎的 C++17 工程，使用 CMake 管理窗口、Vulkan 图形、物理、音频、资源、网络和工具界面的底层依赖。引擎自有代码采用清晰的单层职责目录，公共边界只使用 C ABI。

画面方向是**明亮、自然、物理可信的写实**：让天空、日光、材质反射和空间明暗自己形成层次，保留亮部的空气感和颜色，而不是靠电影胶片式调色或后期滤镜统一画面。所有产品画面走同一条 Vulkan 纯光追路径，不提供光栅回退。

当前已实现 SDL3 窗口、Vulkan 交换链、Tenon Mortis 窗口纯光追模块，以及独立的无屏渲染 API。GPU 路径支持 metallic-roughness PBR、方向光/点光/聚光、程序化天空、软阴影、SSAA、六类 AOV、设备端联合双边降噪、一次漫反射间接光、一次镜面反射和近似折射；窗口路径在 GPU 上完成 PBR Neutral 色调映射并直接写入交换链。运行时侧提供实体组件场景图、glTF 2.0 导入、实例任务系统、帧分配器，以及独立的键鼠/手柄动作映射模块。Linux x86_64 Release 构建与 CTest 全部通过，当前共 24 项测试。

运行时发布 ABI 已提供 `TRuntime`、`TNSCoreRuntime`、可选的 `TNSModRuntime` 和 `TDeps` 四个共享库目标。`TDeps` 使用全归档链接选项，把引擎第三方静态库聚合进单个动态库；Linux 输出 `.so`，Windows 输出 `.dll` 和导入库 `.lib`。当前 API 是稳定的 C ABI 骨架，后续脚本 AOT、GC、对象模型和 Mod VM 可以在不改变加载方式的前提下填充实现。

## 环境要求

- Linux x86_64：当前依赖初始化脚本支持的平台。
- CMake 3.28 或更高版本、Ninja、GNU Make、GCC/G++、GNU binutils。
- Python 3.12 或更高版本、Perl、curl、pkg-config。
- X11、D-Bus、TBB、音频等系统开发包，以及首次下载依赖所需的网络连接。

引擎目标使用 C++17，并禁用编译器语言扩展；第三方库按各自上游构建要求编译。以 Ubuntu 24.04 x86_64 为例，安装开发环境：

```sh
sudo apt update
sudo apt install -y \
  build-essential cmake ninja-build python3 perl curl ca-certificates pkg-config \
  libtext-template-perl libtbb-dev libdbus-1-dev libudev-dev \
  libx11-dev libxext-dev libxcursor-dev libxi-dev libxfixes-dev \
  libxrandr-dev libxss-dev libxtst-dev libxkbcommon-dev \
  libasound2-dev libpulse-dev
```

请确认发行版提供的 CMake 和 Python 满足上述版本。zlib 由项目源码构建，Steam Audio 也使用该 PIC 静态版本；OIDN 的静态库仍需要系统共享 TBB 运行库。

## 构建与运行

以下命令均在本仓库根目录执行。首次初始化使用统一入口：

```sh
python3 tools/setup_dependencies.py --jobs 2
```

该入口下载依赖，准备 OpenSSL、OIDN、zlib 和 Steam Audio 的本地安装前缀，再配置主工程、构建并执行 CTest。脚本会复用已验证的安装和增量构建产物。

依赖初始化完成后，可单独配置、增量构建、测试和运行主工程：

```sh
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure
./build-release/tenon
```

运行时共享库和 C++ consumer 示例会输出到 `build-release/runtime/`：

```text
TRuntime.so / TRuntime.dll
TNSCoreRuntime.so / TNSCoreRuntime.dll
TNSModRuntime.so / TNSModRuntime.dll   # TENON_BUILD_MOD_RUNTIME=ON 时
TDeps.so / TDeps.dll
tenon_runtime_sample
```

consumer 只需要包含 `runtime/include/tenon_runtime.h`，并链接 `TRuntime`。示例源码见 `runtime/sample/consumer.cpp`。关闭完整依赖时也可以只验证运行时 ABI：

```sh
cmake -S . -B build-runtime -G Ninja -DTENON_BUILD_DEPENDENCIES=OFF
cmake --build build-runtime --parallel 2
./build-runtime/runtime/tenon_runtime_sample
```

Windows 交叉编译（MinGW-w64）使用仓库提供的 toolchain；MSVC 则使用 Visual Studio 的 x64 生成器：

```sh
cmake -S . -B build-windows -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE=cmake/mingw-w64-x86_64.cmake \
  -DCMAKE_BUILD_TYPE=Release -DTENON_BUILD_DEPENDENCIES=OFF
cmake --build build-windows --parallel 2
```

Windows 输出位于 `build-windows/runtime/`：`TRuntime.dll`、`TNSCoreRuntime.dll`、可选的 `TNSModRuntime.dll`、`TDeps.dll` 及对应的导入库（MinGW 为 `.dll.a`，MSVC 为 `.lib`）。Windows 上开启完整第三方依赖时，需要先为目标平台构建对应的 SDL3、Vulkan、OIDN、OpenSSL 等归档，再将 `TENON_DEPENDENCY_PREFIX` 指向该平台前缀；Linux 前缀不能直接用于 Windows 链接。

开启 Mod 运行时：

```sh
cmake -S . -B build-mod -G Ninja -DTENON_BUILD_DEPENDENCIES=OFF -DTENON_BUILD_MOD_RUNTIME=ON
```

`TENON_BUILD_DEPENDENCIES` 默认开启。`tenon` 通过 `tenon::dependencies` 链接依赖，`tenon_dependencies` 目标负责构建和收集依赖库。普通库产物放在 `build-release/lib/Release/`；OpenSSL、OIDN、Steam Audio 的独立构建先安装到 `third_party/install/linux-x86_64/<name>/`，随后由收集目标复制其静态库。

CTest 的 `tenon_dependencies` 测试运行 `tenon_dependency_check`，检查无窗口环境下的库链接与基础调用，包括着色器编译和反射、压缩、资源解析、OIDN CPU 设备、Steam Audio 上下文与 ImGui docking。测试通过仅说明这些检查通过。后续完整窗口渲染还需要可用的 Vulkan ICD／图形驱动和桌面环境；文件对话框还需要 D-Bus 会话及可用的 xdg-desktop-portal 后端。当前窗口相关配置启用 X11，可使用提供 X11 或 XWayland 的桌面。

CTest 的 `tenon_tml` 测试独立验证 TML 模块，不需要图形设备或第三方库。模块测试默认开启，通过 `TENON_BUILD_TESTS=OFF` 关闭。

## 引擎库（窗口 + Vulkan + Tenon Mortis）

`tenon_engine` 是可通过纯 C 头文件使用的共享库。公共 ABI 位于 `include/tenon/TenonEngine.h`，光追 ABI 位于 `include/tenon/TenonMortis.h`，两者都不包含 SDL3 或 Vulkan 头文件；应用通过不透明句柄创建引擎、窗口、渲染器和 Tenon Mortis 模块。窗口后端使用 SDL3，Vulkan 实例/设备/交换链在 `render/`，纯光追模块在 `mortis/`。

基础窗口路径可以清屏并驱动交换链；Tenon Mortis 是纯光追路径，要求设备具备 `VK_KHR_acceleration_structure`、`VK_KHR_ray_tracing_pipeline`、`VK_KHR_deferred_host_operations` 和 buffer device address，不提供光栅回退。当前链路是“BLAS/TLAS → 运行时 GLSL 编译 → RT pipeline/SBT → trace → GPU tone map → swapchain”，只有调用 `tenon_mortis_read_pixels` 时才把 HDR 读回主机。窗口事件现在包含键盘、鼠标、焦点和 resize；交换链在 resize 后自动重建。

```sh
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DTENON_ENABLE_MORTIS_TEST=ON
cmake --build build-release --target tenon_engine tenon_window_sample \
  tenon_mortis_sample --parallel 2
./build-release/samples/tenon_window_sample --frames 3
./build-release/samples/tenon_mortis_sample --frames 3
SDL_VIDEODRIVER=offscreen ./build-release/samples/tenon_mortis_frame_sample --frames 1
```

`TENON_BUILD_ENGINE` 默认跟随 `TENON_BUILD_DEPENDENCIES`；引擎库需要 SDL3、Vulkan Headers、Vulkan Loader 和 glslang。C ABI、榫卯试装、清屏、光追冒烟和窗口/离线一致性测试已接入 CTest；光追测试用 `-DTENON_ENABLE_MORTIS_TEST=ON` 开启，在无 RT 设备上跳过。Linux 输出 `lib/Release/libtenon_engine.so`，Windows 输出 `tenon_engine.dll` 及导入库。架构见 [EngineArchitecture.md](EngineArchitecture.md)，光追模块和命名约定见 [MortisArchitecture.md](MortisArchitecture.md)。

### 通用渲染接口与无屏出图

公共渲染契约单独放在 `render/include/tenon/render/`，通过 `<tenon/render/Render.h>` 或 `<tenon/TenonEngine.h>` 引用。当前提供：

- 三角形网格、立方体、平面、球体、圆环图元，实例变换、可见性掩码、材质索引和线性 base color；
- metallic-roughness PBR 材质：base color、emissive、metallic、roughness、IOR、transmission；
- 方向光、点光、聚光；方向光角半径软阴影，逐灯 shadow flag；程序化渐变天空与太阳盘；
- 摄影机 look-at、透视/正交投影、FOV、裁剪面；
- CPU 多弹道路径追踪、光追阴影、视锥集群光照、下一事件估计和俄罗斯轮盘；
- 内部/输出分辨率分离、box resolve、可选 2x/4x SSAA、六类 AOV（深度、运动矢量、法线、反照率、粗糙度、高光命中距离）；
- CPU 参考路径可选 OIDN RT 降噪；Vulkan 离屏路径使用设备端联合双边降噪，并支持 RGBA8/RGBA32F 读回和 PNG 导出；
- 无窗口 Vulkan RT 后端：BLAS/TLAS、RT pipeline/SBT、PBR 材质、渐变天空、方向/点/聚光、方向光角半径软阴影、SSAA、六类 AOV、设备端联合双边降噪、一次漫反射间接光、一次镜面反射、带 IOR 的近似折射，以及带亚像素 jitter 的深度校验时域重投影；不回退光栅或 CPU。
- GPU 色调映射：Khronos PBR Neutral；CPU 导出和窗口读回使用同一转换，交换链呈现走 GPU fullscreen pass。

CPU 参考光追用于服务器出图和确定性验证，不需要显示服务。Vulkan 路径在创建时显式初始化无窗口设备，RT 不可用就失败，不会静默切换后端。

```sh
cmake --build build-release --target tenon_offline_showcase_sample --parallel 2
./build-release/samples/tenon_offline_showcase_sample --output /tmp/showcase.png --spp 24 --ssaa 2
./build-release/samples/tenon_offline_showcase_sample --path vulkan --output /tmp/gpu.png --spp 8 --ssaa 2
ctest --test-dir build-release -R 'tenon_offline|tenon_gpu|tenon_render_aov|tenon_scene|tenon_gltf' --output-on-failure
```

纯 C 示例见 `samples/OfflineCubeSample.c`、`samples/OfflineShowcaseSample.c` 与 `samples/SunlitGallerySample.c`。**GPU 是目标产品渲染路径，CPU 参考只用于确定性验证**；GPU 使用直接光 PBR、天空环境项、一次漫反射间接光和一次镜面反射，CPU 走多弹道路径追踪与降噪，因此两者视觉接近但不是逐像素一致。GPU 窗口运行时和离线导出现在使用同一个 `VulkanOfflineScene`/`VulkanOfflinePipeline` 着色核心；`tenon_mortis_render_frame` 把同一帧渲染到窗口并可用 `tenon_mortis_read_pixels` 读回，`tenon_mortis_runtime_parity` 在同一分辨率、采样和 seed 下与离线图像做逐字节比较，当前差异为 0。`tenon_gpu_export_parity` 另外校验同一 HDR 的导出字节一致。产品级统一方案见 [RendererVision.md](RendererVision.md)。渲染架构、输入与玩法、后端能力矩阵、集群光照和 DLSS 预留契约见 [RenderingArchitecture.md](RenderingArchitecture.md)、[InputAndGameplay.md](InputAndGameplay.md)、[RendererVision.md](RendererVision.md)、[render/DLSSIntegration.md](render/DLSSIntegration.md) 和 [SceneAndAssets.md](SceneAndAssets.md)。

### 示例画面

![Tenon sunlit gallery](artifacts/TenonGallery.png)

`samples/SunlitGallerySample.c` 用纯 GPU 光追渲染一个明亮的户外石廊：日光、天空云层、一次漫反射反弹、软阴影、金属/陶瓷/石材和 SSAA。默认 1280×720、24 spp、2× SSAA，并启用设备端降噪：

```sh
cmake --build build-release --target tenon_sunlit_gallery_sample --parallel 2
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 \
  --spp 24 --ssaa 2
```

如果只想快速检查着色器，可用 640×360、8 spp、单倍采样并加 `--no-denoise`。

### 基础游戏示例

`samples/GameSample.c` 把同一个画廊做成可走动的第一人称小关卡：WASD 移动、Shift 奔跑、鼠标观察、R 重置，收集 6 个发光方块；窗口标题显示进度。几何和材质来自 `samples/GalleryWorld.h`，因此示例画面与静态出图使用同一套世界。

```sh
cmake --build build-release --target tenon_game_sample --parallel 2
./build-release/samples/tenon_game_sample
SDL_VIDEODRIVER=offscreen ./build-release/samples/tenon_game_sample --frames 3
```

窗口事件通过公共 C ABI 的 `TenonEvent` 暴露键盘、鼠标、焦点和 resize；相对鼠标捕获使用 `tenon_window_set_relative_mouse`，不依赖 SDL 头文件。独立的输入模块 `<tenon/TenonInput.h>` 把事件归并为命名动作，支持键鼠、手柄、死区、边沿检测和震动；游戏示例用 WASD/左摇杆移动、Shift/右肩键奔跑、鼠标/右摇杆观察、R/Back 重置。

示例已拆为 `GameSample.c`（主循环）、`GameSession.c`（会话和场景）、`GameFrame.c`（输入、移动、碰撞和提交）以及 `GalleryWorld.c`（共享世界），避免把玩法逻辑堆在单个文件里。示例在 960×540、2 spp 下运行，实时帧率取决于 GPU 的 RT 性能；真实显卡上可提高 `samples_per_pixel` 或启用时域重投影。输入模块的契约、每帧调用顺序和剩余差距见 [InputAndGameplay.md](InputAndGameplay.md)。

SSAA 通过“内部渲染分辨率高于输出分辨率”实现，CPU 与 Vulkan 后端共用 box resolve；方向光可用 `angular_radius_degrees` 产生软阴影，`shadow_flags` 可关闭补光投影，只保留主光影子。

当前边界需要明确：GPU 光追仍是“直接光 + 一次漫反射反弹 + 一次反射/折射”，不是 Lumen 级全局光照；时域重投影使用亚像素 jitter、深度校验和固定 18% 累积，但没有 TSR 的邻域裁切、方差估计或光学流；DLSS/FSR、Nanite 类虚拟几何和纹理采样尚未实现；折射是单段 cull-back-face 近似，没有玻璃厚度和色散。CPU 参考后端可以在公共 API 中显式选择，但只用于确定性验证，不是发行画面。完整清单和下一阶段拆分见 [TODO.md](TODO.md)。

命名与格式：文件名使用 PascalCase 且必须具体（例如 `MortisShaderBindingTable.cpp`，不使用 `util.cpp`/`common.h`）；C ABI 保持 `tenon_snake_case`，类型 PascalCase，方法 camelCase，成员 camelCase 加尾下划线。注释只解释意图、单位、所有权和约束，使用简洁的 Javadoc/单行注释，不使用 ASCII 分隔横幅。格式策略见 `.clang-format`；单文件不超过 300 行，由 `tools/CheckSourceLength.py` 检查。

## TML 模块

包含 `io/tml.h` 并链接静态目标 `tenon::tml` 即可读取 TML。模块支持设计中的五组文件示例、基础字段类型与重名检查、UTF-8 错误定位，以及保留注释和未知内容的文本编辑与写回。使用说明见 [io/TML.md](io/TML.md)，正式规则见 [DESIGN.md](DESIGN.md#12-tml-统一描述格式)。

当前接口处理内存文本；项目资源加载、游戏树建立、完整实体类型校验和二进制产物尚待接入。缺少宿主实体或类型清单时，校验结果显式列出待完成检查。

## 项目结构

```text
.
├── core/           # 核心类型、生命周期、日志、任务等基础设施
├── input/          # 动作映射、键鼠/手柄状态、边沿、死区和震动
├── platform/       # 窗口、事件泵与操作系统适配
├── render/         # Vulkan 渲染、GPU 资源、着色器与降噪
├── mortis/         # Tenon Mortis 纯光追模块：AS、RT pipeline、SBT、帧驱动
├── scene/          # 实体组件场景图、层级变换、场景到渲染实例桥接
├── physics/        # Jolt 物理集成（预留）
├── audio/          # 音频设备、解码、混音与 Steam Audio 空间声学（预留）
├── animation/      # 骨骼、动画采样与混合（预留）
├── asset/          # glTF 2.0 导入与资源元数据
├── io/             # TML 解析、校验、写回；文件、流与数据读写
├── network/        # 网络通信、WebSocket 与 TLS
├── ui/             # ImGui 工具界面与原生文件对话框
├── src/            # 保留原始程序入口 main.cpp
├── include/        # 公共 C ABI 头文件（TenonEngine.h、TenonInput.h、TenonMortis.h）
├── tests/          # C ABI、PBR/AOV、场景、glTF、任务与光追测试
├── samples/        # 纯 C 示例：窗口、Mortis、离屏出图、共享美术世界与可玩关卡
├── cmake/          # Dependencies.cmake、EngineTargets.cmake 等构建配置
├── tools/          # 依赖清单、下载／构建脚本与依赖检查程序
├── third_party/    # 完整上游源码目录、工具包与本地安装前缀
├── build-release/  # 主工程 Release 构建目录
├── build-deps/     # 依赖下载缓存、独立构建、日志与来源清单
├── build/          # 本地其他构建目录
├── CMakeLists.txt
├── README.md
├── TODO.md         # 已完成能力与下一阶段拆分
└── LICENSE
```

上述职责目录彼此平级，头文件和实现文件直接放在各自目录中；公共渲染头单独位于 `render/include/tenon/render/`。新增源文件时显式更新 CMake 目标和 CTest。第三方库保留自己的原生目录层级。

## 第三方依赖

依赖栈包括 SDL3、Vulkan Headers／Loader、VMA、glslang、SPIRV-Reflect、Jolt、stb、zlib、cgltf、LMDB、OIDN、Steam Audio、dr_libs、GLM、meshoptimizer、Basis Universal、IXWebSocket、OpenSSL、Dear ImGui 和 Native File Dialog Extended。

Dear ImGui 统一使用一份 docking 分支源码，并编译 SDL3 和 Vulkan 后端；Native File Dialog 使用 Extended 版本的 xdg-desktop-portal 后端。Linux Vulkan Loader 按上游配置生成共享库，其他引擎依赖尽量生成静态库；系统图形驱动、共享 TBB 和系统运行库仍由运行环境提供。

固定版本、CMake 目标、产物位置和辅助依赖见 [第三方依赖说明](third_party/README.md)。普通依赖由 `tools/dependencies.json` 锁定提交和归档 SHA-256；OpenSSL、OIDN／ISPC、Steam Audio 及其辅助库由各自构建脚本锁定。依赖清单、脚本和文档随项目维护；下载的 `third_party/` 子目录、安装前缀和构建产物由 `.gitignore` 忽略。

## 协议

Tenon 自有代码使用 [MIT 协议](LICENSE)。第三方库、工具和其内嵌代码遵循各自的许可证；保留上游源码中的全部许可证、版权声明和第三方声明，并在分发时附带适用的声明。
