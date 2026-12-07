<p>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-light.svg#gh-light-mode-only" alt="Tenon Engine" width="40"></a>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-dark.svg#gh-dark-mode-only" alt="Tenon Engine" width="40"></a>
</p>

<div align="center">


# Tenon 引擎

**为实时世界造的榫卯。**

整个游戏是一棵实体节点构成的树，节点彼此嵌接，并由 TenonScript 驱动。
渲染是 Vulkan 路径追踪，没有光栅回退。

<a href="https://tenonengine.com"><img alt="Website" src="https://img.shields.io/badge/tenonengine.com-live-8a5a3b?style=flat-square&labelColor=17130f"></a>
<img alt="C++17" src="https://img.shields.io/badge/C%2B%2B-17-1c1a18?style=flat-square">
<img alt="Vulkan" src="https://img.shields.io/badge/Vulkan-path%20tracing%20only-b03a2e?style=flat-square">
<img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%C2%B7%20Windows-4a4a4a?style=flat-square">
<img alt="License" src="https://img.shields.io/badge/license-MIT-6b7f52?style=flat-square">
<img alt="Status" src="https://img.shields.io/badge/status-in%20development-c9a227?style=flat-square">

[English](README.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

> **开发中 · 尚未发布。** Tenon 是一个榫头一个榫头接起来的；下面各节说明哪里已经下料装好，哪里还摆在木工凳上。

---

## 两件，无钉。

榫头被削到正好落进卯眼，两件靠形状咬住。Tenon 也用同样的方式搭游戏：实体节点嵌成同一棵树，每一件都坐在它该在的位置。

| | | |
| --- | --- | --- |
| **实体 Entity** | 节点 | 树的基本单位。它的字段是属性，属性不是节点。 |
| **嫁接 Graft** | `project.tproj` | 把一个实体绑成另一个节点的附属件。写在 TML 里，绝不写在脚本里。 |
| **附着 Attach** | 运行时 | 把这个附属件实例化到一个属性上，实例就落在字段指定的位置。 |

```tml
project MyGame {
  tree {
    Maps { mount level_01 = levels/level_01.tnm; }
    Scripts { scripts = [scripts/player.tns, scripts/enemy.tns]; }
  }
  embed {
    from scripts/common/health.tns as health;
    onto $enemy_01;
  }
}
```

## 一树到底，没有松动的东西。

根节点就是游戏本身，其余全部嵌接上去。树说明什么存在、怎么行动。渲染、物理和音频是**后端**——它们不是节点，永远不会出现在树里。

- **一个块名。** 每个实体只有一个块名，在整个项目内唯一。脚本用 `$BlockName` 引用它，编译为 `NodePath`：AOT 用固定表槽位，VM 用带版本的内联缓存。
- **逻辑不进树。** `.tns` 只放游戏逻辑，不放任何结构。游戏的形状在 `project.tproj`，配置在 `project.tconf`。
- **全都是 TML。** 一种可读、可手改的标记语言，管项目、关卡、配置和语言包。

| 文件 | 内容 |
| --- | --- |
| `project.tproj` | 树，以及每一次嫁接 |
| `project.tconf` | 窗口、关卡、语言、光追预算 |
| `.tnm` | 一个文件一层关；文件名与 `level` 块名锁死 |
| `*.tml` | 语言包与包索引 |
| `.tns` | TenonScript 游戏逻辑 |

## 一次构建怎么跑起来

| | |
| --- | --- |
| **TRuntime** | 运行时入口：`tenon_runtime_initialize` 调用 TNSCoreRuntime 与 TDeps 的桩，二者只设置标志。`tenon_runtime_symbol` 返回 TRuntime 模块中所定义函数的地址，否则返回 NULL。 |
| **TNSCoreRuntime** | 共享库，初始化与关闭只设置标志 |
| **TNSModRuntime** | 桩共享库，仅当 `TENON_BUILD_MOD_RUNTIME` 为 ON 时构建（默认 OFF） |
| **TDeps** | 所有第三方静态库聚合成的一个动态库 |

最多随包发布四个运行时库。引擎是 `libtenon_engine`。C ABI 是唯一的边界，它不携带 C++ 类型、STL 容器和异常。

## 今天已经下料并装好的部分

| 领域 | 状态 |
| --- | --- |
| **渲染** | 经 `render/` 与 `mortis/` 的 GPU 路径追踪：金属度-粗糙度 PBR、平行光/点光/聚光、带角半径的软阴影、程序化天空与云细节、SSAA、六张 AOV、设备端联合双边降噪、一次漫反射弹射、一次镜面反射、IOR 折射、亚像素抖动配合带深度校验的时间重投影。窗口与离线捕获共用同一份着色器核心，逐字节一致。 |
| **场景** | 实体/组件图，带代际校验的句柄、层级、glTF 2.0 导入、场景到渲染器的桥。 |
| **世界模型** | `GameWorld`：块名表、具类型属性、`createStatic` / `spawn` / `destroy` / `setParent`、世界版本号。一份通过校验的 `.tnm` 会载入 `GameWorld`：嵌套的 `entity` 块经 `setParent` 成为子节点，`pos` 设置局部平移，其余都记成属性。`embed`、`from`、`onto` 与 `mount` 会被跳过，不创建实体。 |
| **输入** | 独立动作映射：键盘、鼠标、第一只手柄、死区、边沿触发、震动——C ABI 之上不出现 SDL 类型。 |
| **TML** | 解析器、校验器，以及保留注释的写回。 |
| **TenonScript** | 独立仓库。本树没有脚本编译器，也没有 Cranelift pin。 |
| **尚未完成** | `project.tproj` → 世界加载、物理、音频、动画、网络、UI、编辑器、安装器。 |

25 个无头测试覆盖 ABI、输入、CPU 与 GPU 捕获、AOV、降噪、时间状态、场景、glTF、窗口与离线一致性、关卡加载、运行时符号查找，以及 300 行源码预算。

## 渲染

Tenon Mortis 是引擎榫头对应的卯眼：光线从这一头进去，辐亮度从另一头回来。它是纯硬件光追——缺少 `VK_KHR_acceleration_structure` 与 `VK_KHR_ray_tracing_pipeline` 的设备会被判为不支持，绝不悄悄降级。

- **几何** —— 每网格 BLAS、每实例 TLAS、运行时 GLSL → SPIR-V。
- **光照** —— 解析式计算太阳与锥形采样的半影、点光与聚光、带日面与云细节的渐变天空、一次余弦加权间接弹射。
- **成像** —— 内部分辨率与输出分辨率分离以支持 1×/2×/4× SSAA、盒式解析、六张 AOV、GPU 上做 `PBR Neutral` 色调映射后直接写交换链。
- **重建** —— 确定性亚像素抖动、带深度校验的重投影并混合 18% 历史、离线帧在设备端做联合双边降噪。

CPU 路径追踪保留为确定性参考后端，而不是一种画面风格。光度学大气（瑞利/米氏/臭氧）、体积云、纹理采样、持久化加速结构、厂商超分仍在计划中。

<div align="center">
<img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/TenonGallery.png" alt="石廝，由 GPU 光绥渲染——tenon_sunlit_gallery_sample，1280×720，24 spp，2× SSAA。" width="900">
<br>
<sub>石廝，由 GPU 光绥渲染——tenon_sunlit_gallery_sample，1280×720，24 spp，2× SSAA。</sub>
</div>

## 构建

Linux x86_64 是受支持的引导平台；Windows 构建运行时 ABI，并用 MinGW-w64 交叉编译。

```sh
git clone https://github.com/datatype-tech/tenon.git && cd tenon

# 首次：抓取并构建固定版本的第三方依赖，然后配置、构建并运行完整测试
python3 tools/setup_dependencies.py --jobs 2

# 之后
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure

# 画廊，由 GPU 光追出图
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2

# 可玩的画廊：WASD / 左摇杆，鼠标 / 右摇杆，Shift 冲刺，R 重置
./build-release/samples/tenon_game_sample
```

要求：CMake 3.28+、Ninja、GCC/G++、Python 3.12+，以及下列系统包。每个依赖的版本与 SHA-256 都钉在 `tools/dependencies.json`。

<details>
<summary>Ubuntu 24.04 开发包</summary>

```sh
sudo apt update
sudo apt install -y \
  build-essential cmake ninja-build python3 perl curl ca-certificates pkg-config \
  libtext-template-perl libtbb-dev libdbus-1-dev libudev-dev \
  libx11-dev libxext-dev libxcursor-dev libxi-dev libxfixes-dev \
  libxrandr-dev libxss-dev libxtst-dev libxkbcommon-dev \
  libasound2-dev libpulse-dev
```

</details>

运行示例需要支持光追的 Vulkan 驱动；测试用 `SDL_VIDEODRIVER=offscreen` 加软件 Vulkan ICD 即可。

## 文档

设计文字——实体树、Mortis 榫卯图、渲染契约、TML 语法——都在 [tenonengine.com](https://tenonengine.com)。这个仓库发布的是引擎本身：公共头文件就是 ABI 契约，其余部分由示例说明。[third_party/README.md](third_party/README.md) 列出每个依赖、版本与构建开关，因为构建时要用到。

## 参与贡献

Tenon 在公开场合开发。提交 PR 前先读 [CONTRIBUTING.md](CONTRIBUTING.md)，报告漏洞前先读 [SECURITY.md](SECURITY.md)；参与即适用[行为准则](CODE_OF_CONDUCT.md)。

本仓库**只发布引擎**。TenonScript 在它自己的仓库里，所以添加第二个脚本运行时、光栅渲染器或并行成像路径的 PR 不在范围内。CI 在 Linux 上构建运行时 ABI、跑完整依赖构建与全量测试，并为 Windows 交叉编译运行时。

## 只靠形状咬住

榫卯在中国木构大殿里已经承重一千多年——五台山佛光寺东大殿的斗栱自 857 年立到现在，南禅寺大殿自 782 年。Tenon 借的是原理，不是纹样：因为合适，所以咬住。

## 许可

Tenon 自身代码为 [MIT](LICENSE)。第三方库保留各自的上游许可；每一份版权与 NOTICE 文件都原样保留，并随二进制一起分发。

<div align="center">

**[tenonengine.com](https://tenonengine.com)** · **[github.com/datatype-tech/tenon](https://github.com/datatype-tech/tenon)**

<a href="https://dtio.org">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-light.svg#gh-light-mode-only" alt="datatype" width="44">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-dark.svg#gh-dark-mode-only" alt="datatype" width="44">
</a>

<sub>由 <a href="https://dtio.org">datatype-tech</a> 团队维护 · 仍在工坊里。</sub>

</div>
