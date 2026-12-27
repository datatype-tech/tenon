# 旧版运行库与工程迁移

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
