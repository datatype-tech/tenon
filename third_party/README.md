# 第三方依赖

本目录保存 Tenon 的完整上游源码归档内容、构建工具包和本地安装前缀。当前工作区已下载全部锁定的库源码，保留原生子目录以及归档中的文档、测试、示例和许可证。Linux x86_64 Release 构建和 CTest 已通过，下表中的 28 个静态库以及 Vulkan Loader 共享库均已生成。

完整源码指所下载归档中的全部文件和目录；PFFFT 未启用的可选基准测试子模块未单独下载。OIDN 使用包含实际模型权重的源码发布包，ISPC 使用固定版本的 Linux 二进制工具包。

## 目录与版本控制

```text
third_party/
├── README.md
├── <name>/                  # 各库的完整上游目录；具体名称见下表
├── ispc/                    # OIDN 使用的固定版本编译器工具包
└── install/linux-x86_64/
    ├── openssl/             # 头文件、静态库、CMake／pkg-config 配置
    ├── oidn/                # 头文件、CPU 静态库、CMake 配置
    ├── steam_audio/         # 头文件、静态库、flatc、来源与许可证
    └── zlib/                # Steam Audio 首次构建使用的 PIC 静态 zlib
```

库内部的 `src/`、`include/`、`tests/` 等层级按上游保留。构建只编译选中的目标，保留源码与编译全部上游工具是两个独立步骤。

依赖清单、下载／构建脚本和本说明随项目维护。`.gitignore` 的 `/third_party/*/` 忽略下载的源码、工具包和安装目录；`build/`、`build-*/`、`build-deps/` 忽略本地产物，包括静态库和共享库。`third_party/README.md` 本身可纳入版本控制。

## 初始化与主工程构建

当前依赖初始化面向 Linux x86_64。环境要求和系统开发包安装命令见 [项目 README](../README.md)。在仓库根目录使用统一入口：

```sh
python3 tools/setup_dependencies.py --jobs 2
```

统一入口负责依赖下载、OpenSSL／OIDN／Steam Audio 的独立构建、主工程配置、构建和 CTest。首次配置主工程前，脚本先独立构建项目锁定的 PIC 静态 zlib，并将它及匹配的头文件提供给 Steam Audio；主工程中的 `zlibstatic` 使用同一份锁定源码。脚本会复用已有的安装和增量构建产物。

初始化完成后的主工程命令为：

```sh
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2
```

普通依赖由 [cmake/Dependencies.cmake](../cmake/Dependencies.cmake) 纳入主构建。默认开启的 `TENON_BUILD_DEPENDENCIES` 创建聚合接口 `tenon::dependencies` 和收集目标 `tenon_dependencies`。`tenon_dependency_check` 注册为 CTest 测试 `tenon_dependencies`，覆盖无窗口的链接与基础调用。完整图形运行还需要 Vulkan ICD／图形驱动、可用桌面；portal 文件对话框需要桌面 D-Bus 会话和 portal 后端。

## 固定版本、目标与产物

普通库产物相对于 `build-release/lib/Release/`。标注“前缀”的路径相对于 `third_party/install/linux-x86_64/`；主工程的收集目标会把 OpenSSL、OIDN、Steam Audio 的静态库再复制到普通库产物目录。下表中的版本标签之外，提交和 SHA-256 才是下载锁定的依据。

| 库／源码目录 | 固定版本 | CMake 目标／工具 | 主要产物 |
| --- | --- | --- | --- |
| SDL3 · `sdl3/` | `release-3.4.20` | `SDL3-static`／`SDL3::SDL3-static` | `libSDL3.a` |
| Vulkan Headers · `vulkan_headers/` | `vulkan-sdk-1.4.363.0` | `Vulkan::Headers` | 头文件接口，无独立静态库 |
| Vulkan Loader · `vulkan_loader/` | `vulkan-sdk-1.4.363.0` | `vulkan` | `libvulkan.so.1.4.363`，以及 `.so.1`、`.so` 链接 |
| Vulkan Memory Allocator · `vma/` | `v3.5.0` | `vma` | `libvma.a` |
| glslang · `glslang/` | `16.6.0` | `glslang`、`glslang-default-resource-limits` | `libglslang.a`、`libglslang-default-resource-limits.a` |
| SPIRV-Reflect · `spirv_reflect/` | `vulkan-sdk-1.4.363.0` | `spirv-reflect-static` | `libspirv-reflect-static.a` |
| Jolt Physics · `jolt/` | `v5.6.0` | `Jolt` | `libJolt.a` |
| stb · `stb/` | `2026-11-09`，提交 `4e9b368bfc07` | `stb_image`、`stb_image_write`、`stb_truetype`、`stb_vorbis` | `libstb_image.a`、`libstb_image_write.a`、`libstb_truetype.a`、`libstb_vorbis.a` |
| zlib · `zlib/` | `v1.4` | `zlibstatic`／`ZLIB::ZLIB` | `libz.a` |
| cgltf · `cgltf/` | `v1.15` | `cgltf` | `libcgltf.a` |
| LMDB · `lmdb/` | `LMDB_1.0.2` | `lmdb` | `liblmdb.a` |
| Open Image Denoise · `oidn/` | `2.5.1` | `OpenImageDenoise`、`OpenImageDenoise_core`、`OpenImageDenoise_device_cpu` | 前缀 `oidn/lib/` 下的 `libOpenImageDenoise.a`、`libOpenImageDenoise_core.a`、`libOpenImageDenoise_device_cpu.a` |
| Steam Audio · `steam_audio/` | `4.8.1` | `SteamAudio::phonon`（导入目标） | 前缀 `steam_audio/lib/libphonon.a` |
| dr_libs · `dr_libs/` | `wav-0.14.6`，含 WAV 0.14.6、MP3 0.7.4、FLAC 0.13.4 | `dr_libs` | `libdr_libs.a` |
| GLM · `glm/` | `1.0.3` | `glm`／`glm::glm` | `libglm.a` |
| meshoptimizer · `meshoptimizer/` | `v1.3` | `meshoptimizer` | `libmeshoptimizer.a` |
| Basis Universal · `basis_universal/` | `v2_50` | `basisu_encoder` | `libbasisu_encoder.a`，含编码器、转码器与内嵌 Zstandard |
| IXWebSocket · `ixwebsocket/` | `v12.1.0` | `ixwebsocket` | `libixwebsocket.a` |
| OpenSSL · `openssl/` | `3.5.9` | `OpenSSL::SSL`、`OpenSSL::Crypto` | 前缀 `openssl/lib/libssl.a`、`openssl/lib/libcrypto.a` |
| Dear ImGui · `imgui/` | `v1.93.0-docking` | `imgui` | `libimgui.a`，含 SDL3／Vulkan 后端 |
| Native File Dialog Extended · `nativefiledialog/` | `v1.4.1` | `nfd` | `libnfd.a`，使用 portal 后端 |
| FlatBuffers · `flatbuffers/` | `1.12.0` | 独立构建的 `flatc` | 前缀 `steam_audio/bin/flatc` 与 `steam_audio/include/flatbuffers/`；运行时使用头文件 |
| PFFFT · `pffft/` | 提交 `e0bf595c98de` | 独立构建 `PFFFT`，主工程导入 `tenon_pffft` | 前缀 `steam_audio/lib/libpffft.a` |
| libmysofa · `libmysofa/` | `1.3.3` | 独立构建 `mysofa-static`，主工程导入 `tenon_mysofa` | 前缀 `steam_audio/lib/libmysofa.a` |
| ISPC · `ispc/` | `1.30.0` | OIDN 构建时的 `ISPC_EXECUTABLE` | 工具包 `third_party/ispc/bin/ispc`，无引擎库产物 |

这些产物按静态库优先配置，Linux Vulkan Loader 按上游的显式 `SHARED` 目标构建。`BUILD_SHARED_LIBS=OFF` 不会把它变成静态库。OIDN 的三个库为 CPU 静态库，仍通过 `TBB::tbb` 依赖系统共享 TBB；系统 C/C++ 运行库、线程、动态加载、桌面服务与图形驱动也由环境提供。

单头文件库通过构建目录中的实现翻译单元生成真实静态库：stb、dr_libs、cgltf 和 VMA 的胶水源码位于 `build-release/generated/dependencies/`。GLM 启用上游的库目标。Vulkan Headers 和 FlatBuffers 的运行时头文件接口无需额外构造静态库。

## 构建配置与来源记录

- [tools/dependencies.json](../tools/dependencies.json) 锁定 18 个普通上游目录的仓库、版本标签、提交和归档 SHA-256；[fetch_dependencies.py](../tools/fetch_dependencies.py) 下载并校验归档，保留完整目录。
- [build_openssl.py](../tools/build_openssl.py) 锁定 OpenSSL 3.5.9，构建 Release、PIC 静态库，安装开发头文件和包配置。
- [build_oidn.py](../tools/build_oidn.py) 锁定 OIDN 2.5.1 与 ISPC 1.30.0，保留并检查模型权重，启用 RT／RTLightmap 的 CPU 后端，关闭 GPU 后端；其独立编译固定为单任务。
- [build_steam_audio.py](../tools/build_steam_audio.py) 锁定 Steam Audio 及 FlatBuffers、PFFFT、libmysofa，构建 CPU 声学与 PIC 静态库。脚本接受 `--zlib-library` 和 `--zlib-include-dir` 指定匹配的外部静态 zlib 及头文件目录，并记录其哈希。独立构建所需的上游 CMake 兼容调整由该脚本记录和应用。

普通源码归档缓存位于 `build-deps/downloads/`。OpenSSL、OIDN 和 Steam Audio 各自的下载、构建、日志和来源记录位于 `build-deps/<name>/`。源码目录内的来源标记以及独立构建的安装清单用于记录固定输入和本地产物。

主要集成配置如下：

- SDL3 构建静态库，窗口使用 X11，保留音频与输入相关能力；原生 Wayland、OpenGL／OpenGL ES、SDL GPU／Render 等路径关闭，图形接口由 Vulkan 依赖提供。
- glslang 启用 GLSL 到 SPIR-V，关闭 HLSL、SPIRV-Tools 优化器和独立命令行程序；SPIRV-Reflect 单独构建静态反射库。
- Jolt 使用 CPU 物理配置，关闭调试绘制、性能分析、GPU 计算和额外的高阶 SIMD 选项。
- Steam Audio 使用内置 CPU 路径与 PFFFT，关闭 IPP、MKL、Embree、Radeon Rays、TrueAudio Next 等可选加速组件和引擎插件构建。
- Basis Universal 编译编码器、转码器及内嵌 Zstandard，关闭 OpenCL 和额外 astcenc 集成。
- IXWebSocket 启用 OpenSSL TLS 与 zlib。OpenSSL 自身为静态构建，关闭共享库、模块、应用、文档和测试。
- Dear ImGui 只使用一份 docking 源码，并编译 SDL3 与 Vulkan 后端；Vulkan 函数使用动态加载方式。
- Native File Dialog 使用 `btzy/nativefiledialog-extended`，启用 `NFD_PORTAL` 和 X11，通过 D-Bus 调用 xdg-desktop-portal。

## 许可证

Tenon 自有代码的 MIT 许可证不替代任何第三方许可证。保留每个源码树内的全部许可证、版权、NOTICE 和内嵌第三方声明；二进制分发时一并附带适用文件。OpenSSL 和 Steam Audio 构建脚本还会将相应许可证复制到各自安装前缀的 `share/licenses/`。其他声明以各上游源码和发布包内文件为准。
