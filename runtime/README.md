# Tenon Runtime ABI

本目录只承载发布包需要的运行时共享库 ABI 骨架，不包含游戏资源或脚本源码。

| 目标 | 作用 | 默认状态 |
| --- | --- | --- |
| `TRuntime` | 引擎运行时公共入口 | 始终构建 |
| `TNSCoreRuntime` | 脚本核心运行时 ABI | 始终构建 |
| `TNSModRuntime` | Mod 加载运行时 ABI | `TENON_BUILD_MOD_RUNTIME=OFF`；开启 Mod 时设为 `ON` |
| `TDeps` | 第三方静态库聚合动态库 | 始终构建 |

导出函数使用 C ABI，入口定义在 `include/`。Windows 使用 `__declspec(dllexport/dllimport)`，Linux 使用默认可见性。C++ 调用示例位于 `sample/consumer.cpp`。Linux 生成无 `lib` 前缀的 `.so`，Windows 生成 `.dll` 和对应导入库。
