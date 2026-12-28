# 旧版运行库与工程迁移

## 升级 0.1.0 Bid 工程

Tenon 是产品名，项目清单和命令名使用小写 `tenon`。SDK 版本来自根目录的 `bid.mod`。生成的游戏清单同时声明独立的游戏版本与精确的 SDK 依赖。以下是升级前后的变化。

```diff
 package game 1.2.3
-require tenon 0.1.0 .tenon/sdk
+require tenon 0.4.0 .tenon/sdk
```

```sh
tenon --version
tenon check Garden
tenon upgrade Garden --dry-run
tenon upgrade Garden
tenon check Garden --target all
```

- 使用 0.4.0 构建 0.1.0 生成的工程时，本机 SDK 在工程的 `.tenon/` 下生成兼容包，轻量构建使用临时包。两个入口共享当前已测试的模块，保留原版本要求。旧工程的源码、清单、存档均不变。要逐字节重建老版本请使用原 SDK 和依赖。
- `upgrade --dry-run` 将 Bid 源码放到临时目录，保留对其他本地包的引用，用新版本运行 `bid check`。不修改原工程。`upgrade` 通过同样的检查后，保存原始清单到终端显示的 `.tenon/bid.mod-旧版本-摘要`，原子替换清单并更新 SDK 链接。
- 仅更新受管理的 `.tenon/sdk` 依赖。未知版本、自定义依赖路径、链接到外部的清单或 `.tenon` 目录会阻止自动升级。游戏版本、换行、注释和其他依赖仍由项目维护。提交修改后的 `bid.mod` 即可。回退时恢复升级前的清单，再用对应版本运行 `tenon check`。
- 预检只验证 Bid 源码。资源图、各目标链接、画面、设备与存档还要分别测试。使用 [Slots.migrate](saves.md) 管理玩家存档格式。ARM64 轻量 SDK 用 `--target linux-arm64` 检查。

## 旧版生命周期 ABI

归档代码在 [2026-12-26 的提交](https://github.com/datatype-tech/tenon/tree/3a958833ee5c1a2e87a7c60c08bc26c489031842)。这里保留了那一版的五份公开头文件和原始 `RuntimeAbiTest.c`，用当前 C 工具链实现 ABI v1。原始许可证见仓库根目录。兼容层可以独立构建，无需 Bid、Steam Audio、显卡或第三方库。

## 编译和测试

```sh
cmake -S . -B build-abi -G Ninja -DTENON_BUILD_DEPENDENCIES=OFF -DTENON_BUILD_TESTS=ON
cmake --build build-abi --parallel 2
ctest --test-dir build-abi --output-on-failure
cmake --install build-abi --prefix "$PWD/build-abi/sdk"
cmake -S . -B build-win -G Ninja -DCMAKE_TOOLCHAIN_FILE=cmake/mingw-w64-x86_64.cmake \
  -DTENON_BUILD_DEPENDENCIES=OFF -DTENON_BUILD_TESTS=OFF
cmake --build build-win --parallel 2
```

Windows 交叉构建使用 MinGW-w64。动态库和导入库在各自构建目录的 `runtime/` 中。要为原生 Windows 运行器生成两个测试程序，使用 `-DTENON_BUILD_TESTS=ON`。增加 `-DTENON_BUILD_MOD_RUNTIME=ON` 可编译可选的 TNSModRuntime。

Linux 完整引擎构建时加 `-DTENON_LEGACY_ABI=ON` 可同时构建这套库。新游戏正常打包不需要它们。兼容接口也可以用 CMake 的 `Tenon::TRuntime`、`Tenon::TNSCoreRuntime`、`Tenon::TDeps` 目标链接。

## 适用范围

- TRuntime 的 info、initialize、shutdown、symbol 与原来的 v1 调用约定一致。符号查询限于本库的四个公开函数，返回地址可在初始化前取得。TNSCoreRuntime、TDeps 及可选 TNSModRuntime 实现各自的版本信息和生命周期。
- 旧版的运行库接口只负责模块信息与生命周期。这里不包含旧引擎的世界、渲染器、集成的第三方库集合、脚本虚拟机或完整工程格式。旧代码直接链接的 `libtenon_engine` 仍需使用归档版本。
- 迁移游戏时可先保留原工程副本。在一个新的 Bid 工程里放入 glTF、贴图和音频等可复用资源，再重建 TML 关卡、Bid 行为和存档升级逻辑。
