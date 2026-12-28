# Linux ARM64 玩家与轻量 SDK

同一份 Bid 游戏可以单独输出 AArch64 的 Linux 客户端。目标名是 `linux-arm64`。该版本沿用 SDL3、Vulkan 计算光追或 CPU 光追、回放、混音、存档、分区加载和共享刚体求解器。开发机可以是 Linux x86-64 或 Linux ARM64。ARM64 构建只下载播放器需要的库，避开仅提供 Linux x86-64 动态库的 Steam Audio 包。

## 在 Ubuntu 24.04 x86-64 上交叉编译

先准备 [Bid 工具链](../README.md) 和 CMake 3.28 以上版本。Bid 必须带有 LLVM 的 AArch64 目标。以下命令从源码目录执行。

```sh
sudo sh tools/install-ubuntu.sh --arm64
python3 -B tools/arm64_root.py build-deps/arm64
export TENON_ARM64_ROOT="$PWD/build-deps/arm64"
cmake -S . -B build-arm64 -G Ninja --toolchain cmake/aarch64-linux-gnu.cmake
cmake --build build-arm64 --parallel 3
ctest --test-dir build-arm64 --output-on-failure
cmake --install build-arm64 --prefix "$PWD/build-deps/player-sdk"
```

只给安装系统工具的第一条命令使用管理员权限。`arm64_root.py` 用独立的 APT 目录和 Ubuntu 归档密钥检查 24.04 的 arm64 仓库，下载并解包 X11、ALSA 和 libcurl 等开发文件，不注册外部架构、不运行包的安装脚本。输出路径必须尚未存在。已经有这些文件时可跳过下载，直接设置 `TENON_ARM64_ROOT` 指向含 `usr/include` 和 `usr/lib/aarch64-linux-gnu` 的根目录。保留此环境变量，供联机游戏链接和模拟器加载动态库。

```sh
T=./build-deps/player-sdk/bin/tenon
"$T" doctor --json
"$T" init Garden --template meridian
"$T" package Garden -o Garden-ARM
"$T" run Garden --release -- --headless --demo --ticks 3 --stride 3 \
  --renderer software --width 384 --height 216 --capture arm.png
"$T" ship Garden-ARM --target linux --id studio.garden --version 1.0.0 -o Installers
```

`bin/tenon` 在构建主机上运行，轻量 SDK 默认选用它配套的播放器架构。`Garden-ARM/game` 是 ARM64 ELF。把整个目录复制到目标机器，执行 `./game`，或在 Debian 系统安装生成的 `_arm64.deb`。真实设备上的窗口和音频需要 X11（含 XWayland）与 ALSA 运行时。GPU 模式还需 Vulkan 驱动，联机游戏还需 libcurl。发行前按[安装与签名指南](installers.md)补齐维护者信息和签名。

### 使用完整 SDK 和工作台

```sh
export TENON_ARM64_BUILD="$PWD/build-arm64"
./build/bin/tenon doctor --target linux-arm64
./build/bin/tenon package Garden --target linux-arm64 -o Garden-ARM64
./build/bin/tenon studio Garden
```

在工作台的 Linux 运行时里选“ARM64 轻量版”。`TENON_ARM64_BUILD` 也接受已安装的轻量 SDK 前缀。二者的 SDL 接口指纹必须一致。`--target all` 保留 Web、Windows x86-64、Linux x86-64 三端布局，ARM64 单独构建。可用 `TENON_ARM64_CC` 和 `TENON_ARM64_CXX` 更换游戏交叉编译器。meshopt 只需要 C++ 编译器前端，在没有交叉 G++ 时会使用 Clang 18。

## 在 ARM64 主机直接开发

在有 ARM64 版 Bid、C/C++ 编译器、LLVM 18 和本机 SDL 构建依赖的 Linux 主机执行以下命令。可用 `sudo sh tools/install-ubuntu.sh --arm64` 安装 Ubuntu 的构建工具。无需交叉工具链和外部架构依赖目录。

```sh
cmake -S . -B build-player -G Ninja -DTENON_PORTABLE_ONLY=ON
cmake --build build-player --parallel 3
./build-player/bin/tenon doctor
ctest --test-dir build-player --output-on-failure
```

ARM64 主机默认启用该模式。x86-64 主机也能用同一开关单独构建 `linux-live`。安装相应工具后，轻量 SDK 可另行导出 Web、Windows。支持 `init`、`check`、`build`、`run`、`package`、`doctor`、`ship`、`frames` 和 `room`。完整的 Embree、Jolt、Steam Audio、KHR 光追、NGX、离线视频和场景编辑器仍由 Linux x86-64 完整 SDK 提供。

## 测试结果的含义

在 x86-64 上，`run` 使用 `qemu-aarch64 -L /usr/aarch64-linux-gnu`。可用 `TENON_QEMU` 和 `QEMU_LD_PREFIX` 调整。没有 QEMU 时，`doctor` 仍可检查编译、链接和目标 ELF 头，并显示 `link only`。此时 CTest 仅检查打包。模拟器可用于验证移包、CPU 光追、音频文件和网络协议。GPU 帧率、输入、功耗和实际扬声器输出需要 ARM64 真机单独验收。
