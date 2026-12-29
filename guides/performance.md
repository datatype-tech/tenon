# 性能测量与画质开关

这些是当前开发机上的本地对照，系统报告 4 个 CPU 核心。数值用于比较同一环境里的改动，不能推断玩家机器、独显或 RTX 上的帧率。

## 完整 Linux 运行时

相同游戏和场景代码，Release 构建，Bid `-O2`。分别将 `TENON_NATIVE_PREVIEW` 设为 `OFF` 和 `ON`，保持 `--backend cpu`，使用 Embree。加速构建还启用了 TBB。每场景每种配置交替跑 5 次，每次 12 帧，取 `--profile` 中平均帧耗时的中位数。末帧写盘时间不计入。画面为 384 × 216。

| 场景 | Bid 参考版，毫秒 | 加速版，毫秒 | 耗时比 |
| --- | ---: | ---: | ---: |
| 海洋 ocean | 113.82 | 29.31 | 3.88 |
| 河流 river | 119.98 | 28.47 | 4.21 |
| 瀑布 falls | 131.08 | 37.58 | 3.49 |
| 爆浆 burst | 86.88 | 41.10 | 2.11 |
| 浊蚀 ichor | 90.83 | 41.00 | 2.22 |

五个场景的末帧逐通道比较，最大误差为 1 个 8 位色阶。单组命令如下。

```sh
./build/bin/tenon render --scene ocean --backend cpu --quality live --profile \
  --width 384 --height 216 --fps 24 --frames 12 -o build/ocean-check.png
```

### 正交相机的低延迟光追

俯视、等距相机和透视相机共用单采样预览。每个正交像素从平移后的镜头平面发射平行射线，半透明层和局部烟雾也使用相同原点。此路径采用直接照明、逐灯阴影与环境近似，适合编辑和交互。需要多次弹射、光圈采样或累积时仍使用完整积分器。用 `--quality photo` 检查最终成片。

在同一台 Linux 虚拟机上用 `taskset -c 0-2`，从 `tenon init Signal --template coop` 的项目目录运行下面的命令。开启原生预览，每版预热一次，交替运行 7 轮，取 `--profile` 中位数。修正前正交镜头误入单样本路径追踪，整帧 658.20 ms，光追 613.36 ms。修正后整帧 147.32 ms，光追 102.65 ms。两种照明近似不同，这组数字只反映该镜头在提交 `affe05f` 的预览成本。后续加入的逐灯阴影和采样优化见下文。

```sh
tenon render --scene assets/Yard.tnm --backend cpu --quality live --tone filmic \
  --width 700 --height 392 --threads 3 --profile -o yard.png
```

在墙面 x=230..469、y=110..154 的裁片内，以 RGB 平均值比上下左右四邻平均高 32/255 以上为亮点。除外圈共 10,234 个像素，亮点由 672 个降至 0 个。修正后的 Bid 单线程版与原生版整图每通道最大相差 1/255。`cli.ortho` 验证远近物体覆盖范围、半透明层和采样模式。`effects.cpu` 验证非中心烟雾受到墙面遮挡。

### Bid 实时光追并行

同机限制在三个 CPU 核心上，`Release`、`-DTENON_BID_WORKERS=ON -DTENON_NATIVE_PREVIEW=OFF`。命令沿用上节，分别传 `--threads 1` 和 `--threads 3`，输出改为 `-o yard.pfm`。子午庭使用 `--scene meridian --width 480 --height 270`。各预热一次、交替 7 轮，表中以毫秒记录单帧中位数。两种调度的原片均逐字节一致。此组使用提交 `9839d13` 的着色方案。

| 镜头 | 单线程光追 | 三线程光追 | 单线程整帧 | 三线程整帧 |
| --- | ---: | ---: | ---: | ---: |
| Signal Yard，700 × 392 | 841.53 | 311.98 | 978.62 | 457.17 |
| 子午庭，480 × 270 | 445.34 | 174.21 | 855.85 | 585.34 |

整帧还需提交场景、着色后处理等，子午庭首次准备模型的耗时较大。此处测的是完整 Linux 引擎的首帧预览，不推算轻量客户端帧率。`cli.threads` 对比各线程下的透明材质、烟雾、多帧轨道和非整除尺寸。`--profile` 会区分 Bid 实时内核、原生实时内核和完整积分器。

### 逐灯阴影与贴图采样成本

加入逐灯遮挡、基于折射率的高光后，按帧采样发现两个场景约有 13% 至 20% 的 CPU 时间花在材质过滤。引擎现在成组读取相邻四个纹素，共用边界计算，对线性数据贴图并行转换 RGBA。跨虚拟页的四个坐标仍然独立解析页表。另将光探针和环境贴图的 RGBE 解码改为直接构造精确的二次幂。

在同一主机上限制为三个核心，原生实时预览，预热一次、七轮交替取光追阶段中位数。第一次 A/B 比较增加逐灯阴影前后。第二次 A/B 比较在同一光照算法下优化取样前后。两次测量时间不同。子午庭使用 `--scene meridian --width 936 --height 526 --exposure 0.31`，Signal Yard 其余参数见上节。

| 镜头 | 原光照 → 逐灯阴影与 GGX | 保留逐灯阴影，优化取样前 → 后 |
| --- | ---: | ---: |
| Signal Yard | 98.78 → 110.51 ms | 110.32 → 99.60 ms |
| 子午庭 | 257.68 → 297.97 ms | 307.02 → 258.83 ms |

第二组每幅 PNG 与优化前逐字节相同。[边界回归](../tests/native/quad.c)覆盖单像素、奇数尺寸、重复、镜像、钳位、虚拟页边界和全部 256 种 RGBE 指数。运行 `ctest --test-dir build -R 'render.quad|cli.preview_light|cli.ortho'` 复查。

### CPU 离线光追

在同一台 4 核 Linux 虚拟机，交替使用 `--threads 1`、`--threads 4`，每轮交换顺序，共 5 轮。下表取 `--profile` 的 `trace` 中位数，含原片保存与降噪，不含场景提交、后续调色和 PNG 编码。测试使用 `--quality photo --backend cpu --width 256 --height 144 --spp 8 --bounces 6 --exposure 0.31 --save-film`。每轮使用独立的原片文件。每个场景的 EXR 和 PNG 分别逐字节一致。

| 镜头 | 串行，毫秒 | 4 线程，毫秒 | 耗时比 |
| --- | ---: | ---: | ---: |
| 余晖，玻璃吸收 | 2982.31 | 856.37 | 3.48 |
| 子午庭，游戏首帧 | 3638.61 | 998.54 | 3.64 |
| 林廊，打包后 Linux 游戏首帧 | 2474.70 | 725.64 | 3.41 |

`--threads` 的计算范围和限制见[原片文档](film.md#cpu-并行追踪)。[线程回归](../tests/cli/threads.py)还检查非整除尺寸、景深、运动快门、体积、透明材质和高动态范围环境光。

### 夜景、雾与辉光

用 `--scene wind --clip Salute --lod 2 --backend cpu --quality live --width 384 --height 216 --fps 30 --frames 24 --profile` 做了三轮交替测试。两次构建共用同一发布版渲染库，仅切换月亮、星空、雾和辉光的执行路径。Bid 参考版与并行版的 `atmosphere` 耗时中位数分别为 26.60 和 1.55 毫秒，全帧分别为 49.09 和 24.18 毫秒。末帧 PNG 的 SHA-256 相同。此项不包含窗口交换、编码或播放音频。

## 读取流送开销

完整 Linux 和轻量桌面播放器都能用 `--trace 采样.json` 记录帧事件。用 `tenon frames 采样.json -o 帧分析.html` 打开离线报告，对照镜头过界时的光追耗时、区域读取、几何页驻留、淘汰次数与纹理层级。重放时换用新文件名。原始文件中的时间单位为微秒，字节数按 1024² 换算成 MiB。

- `trace.args` 里的 `pageReads`、`pageEvictions` 和 `regions.readBytes` 是累计值。两帧相减可得期间开销。纹理统计只取当前场景绑定的图集。
- `buffers.textureWritten` 和 `textureCopied` 区分本帧主机上传与设备内复用。完整 Vulkan 还给出 `pool.written`（顶点写入）、`binding`（单缓冲限制）和 `fixed`（不可回收缓冲）。这些只涵盖引擎记录的缓冲区。
- 驱动支持堆预算查询时才显示 `heapBudget` 和 `heapUsage`。它们是驱动估算，包含引擎计数之外的占用。工具会忽略旧报告缺少的指标。

### 区域路线对照

用[《林廊》](cloister.md)的 Linux 轻量客户端，固定 `--headless --demo --width 288 --height 162 --ticks 840 --stride 10 --renderer gpu --rays 144 --fx 1 --debug --no-audio`，在 llvmpipe 上回放 84 帧。汇总 `trace.args.buffers.textureWritten`，最初主机上传约 328 MiB，复用解码结果和部分纹理区段后约 162.7 MiB，完整匹配的区域保留图集布局后约 72 MiB。其中包含首次上传。最后一组另有 112 MiB 设备内复制。分别对照第 130、140、300、310、460、470、620、630 和 840 个逻辑步的 PNG，九张图均与原版相同。数值只适用于这组素材与回放。

### Bid 人群避让

[局部避让](navigation.md#局部避让)保持在 Bid 中。引擎构建把当前编译器配套的集合、数学和内存管理代码放在同一编译单元，允许 C 编译器内联错误状态处理。保留越界检查、数学错误和不同内存区的隔离。导航按速度、预测时间和半径给角色分区，拥堵时缩小分区，按预计运动范围筛去不可能碰到的邻居。每个角色按组评估方向。停止一名角色后，复用这一步的候选列表并按角色编号重查接触。

在 Linux x86-64 虚拟机上绑定同一个逻辑核，Bid `-O2`，固定 60 Hz，预测窗口 0.8 秒。每轮各前进 180 步，旧版 `a1651e8` 与新版交替运行 5 轮。下表取各轮每步平均耗时的中位数，包含引擎编译配置和导航两项优化。每隔 9 步输出 128 人的位置和速度，每种场景的轨迹文本摘要都与旧版一致。时间只包含 `Crowd.step`，不含输出、渲染、动画和全局寻路。

| 场景 | 原版 ms | 新版 ms | 耗时比 |
| --- | ---: | ---: | ---: |
| 稀疏对向 | 2.4937 | 0.1280 | 19.48 |
| 混合交叉 | 3.2579 | 0.2564 | 12.71 |
| 向中心聚集 | 42.3793 | 1.4564 | 29.10 |

稀疏场景每次 120 步，重复三次。512、1024、2048 人的中位数分别为 0.559、1.088、2.135 毫秒。另一次 2048 人向中心聚集测试中，连续 360 步平均 20.67 毫秒，前后各 60 步平均为 12.24 和 24.83 毫秒。拥堵时这项计算本身就会超出 60 Hz 的整帧预算。可按距离减少远处人群的更新频次，并限制路口的流量。

在工程根目录运行下面的命令。基准参数依次为人数、场景编号（0、1、2）、步数和可选采样间隔。最后一项为 1 时，独立检查器可验证每步位移、速度上限和连续运动中的最小净距。上述压力测试检查了 10,190,814 对近邻，未发现穿透。

```sh
bid build --root . -O2 --link "$PWD/build/lib/libtenon_native.so" tests/bid/bench_crowd.bid -o build/bench_crowd
LD_LIBRARY_PATH="$PWD/build/lib" build/bench_crowd 128 2 180 > build/dense.txt
LD_LIBRARY_PATH="$PWD/build/lib" build/bench_crowd 2048 2 360 1 | python3 tests/cli/crowd_audit.py 2048 2 360
```

### Bid 场景层级

`World.set_local` 仅在局部矩阵改变时使该节点和已求值的后代失效。隐藏和显示使用独立缓存，移动父节点无需再查询每个子节点能否显示。改挂父节点会同时更新两条路径。成功提交后调用 `remember()`，只记录待更新节点，销毁再创建的槽位不会继承此前的运动轨迹。重复写入相同变换或网格类型和材质槽不会增长 `version()`。

可用下面的命令运行[单叶节点测试](../tests/bid/bench_hierarchy.bid)。每轮在 4096 个节点中移动最后一个，依次读取全部可见性、世界变换和上一帧变换，再记录本帧。输出为层级深度、64 帧合计微秒、变换累加值。相同 Linux 机器上交替运行 7 次，单帧耗时中位数在深度 1、32、256 时分别从 3.70、4.60、12.41 毫秒降到 1.28、1.28、1.24 毫秒。这组数据不含渲染。整棵树同时运动时仍需重新求值所有相关节点。[层级回归](../tests/bid/hierarchy.bid)会对照逐级遍历，检查跳帧、换父级和复用句柄。

```sh
bid run -O2 --root "$PWD" --link "$PWD/build/lib/libtenon_native.so" tests/bid/bench_hierarchy.bid
```

### Bid 关卡解析

TML 读取器按页和短块扫描 UTF-8，连续的实体字段合并成一次属性写入。在 Linux x86-64 的同一逻辑核上，交替运行改动前后两份 Bid `-O2` 程序。每组先预热一次，再取七次的中位数。解析计时从文件读入后开始，到生成世界和可编辑源码区间为止。常驻峰值包含整个进程。没有加载模型，也没有计入着色时间。

| 实体 | 字节 | 原解析毫秒 | 新解析毫秒 | 原峰值 MiB | 新峰值 MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 16,874 | 17.58 | 11.13 | 17.5 | 17.1 |
| 500 | 86,074 | 117.25 | 59.25 | 27.9 | 22.7 |
| 1,600 | 278,774 | 598.13 | 200.40 | 56.2 | 39.6 |

复测时先构建完整 Linux 引擎。用下面的脚本生成同样的混合中英文关卡。输出依次为实体数、文件字节与解析微秒，`time` 另报 KiB。可更换最后一行的文件名。

```sh
python3 - <<'LEVEL'
from pathlib import Path
for size in (100, 500, 1600):
    lines = ['level Hall {']
    for i in range(size):
        lines.append(f'    entity Stone{i} {{ type=box;pos={i},1,2;color=[0.22,0.33,0.44];scale=[1,2,3];'
                     f'roughness=0.45;metallic=0.9;draw=true;hp=100;label="纹理板 {i}";part={i};distance=52.5; }}')
    Path(f'hall{size}.tnm').write_text('\n'.join(lines + ['}']))
LEVEL
bid build -O2 --root "$PWD" --link "$PWD/build/lib/libtenon_native.so" tests/bid/bench_tml.bid -o /tmp/tenon-level
/usr/bin/time -f '%M KiB' /tmp/tenon-level hall1600.tnm
```

## 轻量客户端的三角形加速树

Windows、Linux 轻量版和 Web 共用三角形 BVH。帧报告里的“BVH 深度”从根节点 0 开始，最高 40 层。“最大叶节点”是单个叶节点包含的最大面数，上限 8。空场景两者均为 0。遇到覆盖整张地图的地板、成排立柱和大量相同重心的面，构建器会继续分裂过大的节点。移动已有网格时，保持拓扑并从叶节点重新计算包围盒。

用同一版本的播放器、相同镜头和一致的采样参数对照构建与追踪耗时。拆分后可能产生更多节点和额外的构建开销。若节点总量和追踪耗时都很高，用分区图检查重复加载的子关卡。主机端软件 Vulkan 的结果只适合做同机回归。

#### 测量相交速度

树构建器沿三个轴分别分桶，按表面积和三角形数挑选划分。CPU 直接遍历最近的子节点，只把待查的兄弟节点入栈。x86-64 的 SSE2 和 ARM64 的 NEON 同时测试两个相邻包围盒，保留标量实现。可用 `ctest --test-dir build -R 'platform.(bvh|rays)'` 验证树结构和 8192 条射线的最近命中与任意命中，包括移动顶点后重算包围盒。参考路径遍历全部三角形，使用相同的三角形求交公式。

在同一 Linux 主机用 3 个追踪线程回放《子午庭》前 12 步，固定 `--width 320 --height 180 --rays native --aa taa --fx 2 --ticks 12 --stride 1 --demo --renderer software`。只统计首帧以外的追踪阶段，轮换五次，取每轮中位数的中位数。增加接触遮挡前为 125.75 毫秒，加入遮挡后为 149.99 毫秒，优化遍历与划分后为 97.87 毫秒。这组 121376 个三角形的首次建树约从 32 增至 55 毫秒。分辨率、光线数量和画质设置保持一致。

在 768 × 432 的同机 SSAA4 首帧对照中，仅更换树划分与遍历方式，8 位 RGB 最大通道差在 CPU 为 2，软件 Vulkan 为 1。划分变化可能改变深度相等时命中的三角形。

### 静态几何复用

Windows、Linux 轻量客户端和网页逐段核对上一帧成功提交的网格。摄像机移动时，局部不变的几何可以原地保留。节点变换、网格修订、材质槽、投影 UV、细分等级或起始偏移变化都会使相应区段失效。只记录前 4096 次常规模型和形体提交。动态地形、临时几何和按页选择的面仍然单独提交。帧报告的 `retainedTriangles` 是本帧省去生成和顶点变换的三角形数。即使达到 100%，灯光、机位等变化也可能要求重新追踪。可运行[逐次编辑对照](../tests/portable/retained.py)检查各帧与独立生成的图像一致。

下表用同一台 Linux 主机上的 CPU 光追回放对照引入这项优化前后的构建。固定 3 个追踪线程、320 × 180 输出、96 条横向样本、`aa=off` 和 `fx=2`，用于观察场景准备的开销。每组交替运行五轮，逐轮排除首帧，取场景准备和单帧各阶段合计的中位数、P95，再对五轮取中位数。单位为毫秒。最后一列包括首帧，按面数加权。每组十次末帧 PNG 完全相同。这些数据不预测设备在全高清分辨率下的帧率。

| 回放与逻辑步间隔 | 场景准备 | 整帧 | 整帧 P95 | 复用面比例 |
| --- | ---: | ---: | ---: | ---: |
| 子午庭 120 步，每步 | 9.648 → 0.131 | 30.655 → 19.760 | 32.539 → 21.618 | 99.17% |
| 序厅 120 步，每步 | 5.045 → 0.052 | 20.347 → 14.753 | 21.795 → 15.951 | 99.17% |
| 子午庭 840 步，每 10 步 | 9.557 → 0.135 | 31.564 → 20.605 | 45.328 → 33.259 | 98.60% |

用两个版本从同一份工程构建 `linux-live` 发布客户端，指定全新的输出目录。对照脚本也会检查通关输出和末帧校验值。可省略 `--expect` 来测试没有通关条件的工程。

```sh
python3 tools/compare_players.py before/game after/game -o measurements --ticks 840 --stride 10 --expect solved
tenon frames measurements/before-0.json measurements/after-0.json -o compare.html
```

### 动态几何的局部更新

若面数与顶点数都相同，重提交流程会跳过已保留的区段，逐字节核对其余区段。不到四分之一的面发生变化时，按需建立从面到叶节点、从子节点到父节点的映射，只更新受影响的分支。无法建立辅助表时仍可完整更新。每 16 次更新重新估算包围盒面积和叶节点遍历工作量，超过建树时的 1.35 倍才触发重建。

对非分页网格，WebGPU 和 Vulkan 分别按字节区段更新顶点、面和树节点。两帧复用同一棵树时面序表无需重传。只接受设备上已驻留的上一版，新缓冲、漏交、拓扑重建及分页槽位切换会回退到完整写入或原有分页计划。测试覆盖[模拟显存写入与全树逐节点比对](../tests/native/motion.c)、[浏览器的版本错位](../tests/portable/buffers.mjs)和[几何编辑与实时画面对照](../tests/portable/retained.py)。

可在《子午庭》副本的 `game/mechanism.bid` 中给 `update(scene,state)` 加入下列四行，测试一个带有多个子网格的摆动物体。

```bid
const at=alignment.bead(0);
const id=scene.world.find("EastPendant");
const point=m.add(at,[math.sin(state.ticks*0.12)*0.18,0.0,0.0]);
if (!scene.world.set_local(id,m.transform(point,zero,unit))) return false;
```

固定 `--headless --no-audio --width 256 --height 144 --rays 96 --stride 1 --aa off --fx 1`，不加 `--demo`。本机 Linux 轻量客户端保留了 121376 个三角形中的 115860 个。一次 100 帧 CPU 回放中，排除首帧的加速树中位耗时从 4.05 降到 0.25 毫秒，最高值从 51.15 降到 0.60 毫秒。软件 Vulkan 连续 24 帧中的后 23 帧，`buffers.written` 合计从 291019552 降到 20813056 字节。分别用第 2 至 25 帧、47 至 51 帧及 64、99、100 帧的 CPU 结果对照完整更新和直接跳到目标帧重新建树，两组检查的最大通道差均为 0。

## 同一项目比较 CPU、Vulkan 和 WebGPU

先固定工程、回放、窗口尺寸、采样宽度、特效和抗锯齿。下面的命令把 120 个逻辑步分成 12 帧，每帧都绘制，包含初始化和末帧写盘。Vulkan 计算设备也可能是软件实现。测量时先记录设备名、驱动和是否有其它程序占用 GPU。

```sh
T=./build/bin/tenon
$T init build/Orbit --template meridian
$T build build/Orbit --target linux-live --release
for mode in software gpu; do
  time env TENON_SOFTWARE_THREADS=4 build/Orbit/build/linux-live/game \
    --renderer "$mode" --no-audio --headless --demo --ticks 120 --stride 10 \
    --width 800 --height 450 --rays 400 --fx 2 --aa fxaa --capture "build/$mode.png"
done
$T run build/Orbit --target web
```

在命令打印的地址末尾加 `?renderer=gpu&demo=1&ticks=120&stride=10&width=800&rays=400&aa=fxaa&fx=2&debug=1`。浏览器 F3 面板可导出 JSON。`cpu` 是主线程完成本帧计算和命令提交的时间，`ms` 是两次提交之间的时间。硬件支持时间戳查询时，`gpu.trace`、`gpu.estimate` 和 `gpu.resolve` 分别是光追、补齐缺失样本和后处理耗时。无需补齐时 `gpu.estimate` 为 0。异步执行可能重叠，不能把这些值全部相加。另用 `renderer=software` 比较 Wasm 光追。

## 检查物体运动的画质和开销

[Shuttle](../tests/portable/velocity.bid) 让 17 根黄铜细条横移并旋转，背景有一根深色立柱。在 Linux x86-64 上，输出 480 × 270，启用 `--demo --aa taa --fx 1 --stride 1`。将第 2 至 10 帧和各自的 960 × 540 原生 `ssaa4` 参考帧对比。参考帧按 2 × 2 区域对 RGB 平方取平均后开平方，每个目标像素对应 16 次测量。表中误差按全部 9 帧的 8 位 RGB 通道计算均方根。

| 横向采样 | 只跟踪相机的旧版 | 跟踪物件 | 旧版单线程 CPU 毫秒 | 跟踪并复用后的 CPU 毫秒 |
| --- | ---: | ---: | ---: | ---: |
| 160 | 5.001 | 4.868 | 11.36 | 8.02 |
| 240 | 3.856 | 3.606 | 21.37 | 14.10 |
| 480 | 3.106 | 2.317 | 73.38 | 46.04 |

旧版基于 `8ac8140`。用 `TENON_SOFTWARE_THREADS=1` 运行同一段 10 帧回放，预热一轮后交替测量 6 次，取每次进程用户态 CPU 时间除以 10 的中位数，含启动和场景更新。此指标不含等待时间。镜头移动、多处同时变形或发射额外光线时，实际节省的工作量会不同。用 `ctest --test-dir build -R 'platform.(velocity|hold|edge)|portable.velocity' --output-on-failure` 检查位移、阴影失效、边缘处理和停稳结果。

还可以只切换 Vulkan 计算光追的直接光照复用，保持两版都有物件重投影。在 llvmpipe 单线程软件设备上，320 × 180、特效 1、原生采样第 4 至 10 帧的 `gpuUs.trace` 中位数从 91.98 降至 67.12 毫秒。横向采样 160 时从 26.07 降至 21.93 毫秒。各预热一轮，交替测量 4 轮再取中位数，只统计光追阶段。特效 2 不复用此类光照。软件设备的成绩无法预测独立显卡表现。

## 检查相机运动的画质

[测试场景](../tests/portable/refine.bid)包含反光球体、细斜杆和地面。第 8 至 12 步缓慢移动透视相机，以第 12 步的原生 `ssaa4` 结果为参照，逐像素计算 8 位 RGB 绝对误差的均值。固定 320 × 180 输出和 `rays=160`，本机 CPU 直接跳至第 12 步时误差为 0.593，连续更新 TAA 时为 0.463。软件 Vulkan 的对应结果为 0.557 和 0.432。第 16 步停稳后的结果与同位置直接按原生宽度采样的一帧 TAA 相同。第 17 步跳切后，末帧与单独绘制目标机位相同。

同一场景以 384 × 216 输出、`aa=off`、`rays=96` 比较静止时的逐帧补齐。以相同场景的原生采样为参考，本机 CPU 首帧直接复制每块的样本，误差为 0.926。用实际落点和深度做重建后，首帧为 0.727，第 2 帧为 0.519，第 4 帧为 0.339，第 16 帧为 0。第 2 帧的实测点形成旋转 45 度的方格，这一帧按两条对角线插值。测试还会检查前 6 帧中每个已追踪的像素没有被改写，另用 119、134、182 三档横向射线数覆盖不等宽的小块。

这是单一合成场景的对照，不能推断任意场景下的视觉效果。执行 `ctest --test-dir build -R portable.refine --output-on-failure` 可检查相同的运动、停稳和跳切。构建时开启 `TENON_PORTABLE_TESTS`，加 `TENON_TEST_RENDERER=gpu` 可同时验证计算光追。

## 运动、静止和过载

- **移动相机**时，先检查 `rays` 和 `fx`。几何处理时间过长时，检查 `pages` 记录的页数、字节和待加载量，再调整 `detail-px` 和资源的页预算。
- **镜头停稳**后，按 `film.coverage`、`film.passes` 和 `film.cached` 分组。首次采样、逐帧补齐、复用场景结果的工作量不同。若画面持续出现低分辨率，检查水面、灯光、粒子或物体变换是否一直在更新。
- **实际交互**时，去掉 `ticks` 和 `stride`。`deferred` 表示两帧间因 GPU 忙碌而跳过绘制的模拟步数。自动采样会改变工作量，比较算法时应显式指定 `rays`。浏览器的后备软件设备和硬件独显应分别测量。

检查[分帧采样与历史失效](../tests/portable/refine.py)、[输入与绘制时序](../tests/portable/clock.mjs)和[缓冲上传量](../tests/portable/compute.mjs)。也可以直接观察交互展厅的真实引擎测试。

```sh
$T init build/Exhibits --template showcase
$T build build/Exhibits --target web --release
TENON_BROWSER_TIMES=1 TENON_TEST_RENDERER=gpu node tests/portable/browser.mjs build/Exhibits/build/web showcase
```

逐帧日志依次为帧号、逻辑步、当前等待阶段的累计毫秒数和距上次观察到进度的毫秒数。测试使用 Chrome 软件适配器，含脚本、编译和调度开销。面板字段与调参范围见[实时光追](live-rays.md)。

## 检查贴图需求

将 `samples/meridian/assets/mossy_cobblestone` 中三张 1024 × 1024 图片分别烘为[虚拟贴图](mip-streaming.md#虚拟贴图瓦片)，把反照率、法线和金属度与粗糙度贴到 3 × 3 × 0.02 的墙面上。材质比例 1，`mip_kib=17000`，`mip_blocks=256`。同一张线性数据图也用于环境遮蔽。以 189 × 105、每像素一次采样、零次反弹、关闭降噪、4 倍各向异性输出线性 PFM。

| 镜头 | 当前高清瓦片数 | 含页表的驻留字节 |
| --- | ---: | ---: |
| 近景，垂直视场 16°，距中心面 0.37 | 72 | 1,249,260 |
| 远景，垂直视场 48°，距中心面 1.01 | 60 | 1,052,652 |
| 每帧环绕 36°，连续 6 帧 | 99、135、228、240、144、99 | 峰值 4,001,772 |
| 请求完整精度与完整范围 | 1,020 | 16,781,292 |

这组镜头和另外五组视角共 23 帧。在同一后端对比未分块图片和分块版本，CPU、软件 Vulkan 计算光追和软件 Vulkan 光追管线的所有 RGB 浮点数均一致。这里记录的是已解码贴图和虚拟页表，不包含编码缓存、上传中转和驱动分配。测试依赖足够的每帧读取额度。小预算、间接光照或其他视角仍需用实际游戏核对。可运行 `ctest --test-dir build -R 'tex_tiles|tex_motion' --output-on-failure` 复现[这些镜头](../tests/cli/tex_motion.py)并检查奇数分辨率与跨端移动窗口。

## 碰撞与视线查询

[第一人称控制器](first-person.md)用胶囊扫描检查脚下、墙面和头顶。共享物理按需为静态物件建立包围盒树，直接从动态列表读取运动对象。少于 24 个刚体时走线性扫描。索引依赖物理变换，游戏不必手动刷新。

在这台 Linux x86-64 主机上，使用 GCC `-O3 -ffp-contract=off`。网格间隔 3 米，等比例使用随机朝向的盒、球和胶囊，每 43 个中有 1 个运动学对象。下表按 4 轮交替执行的单线程 CPU 时间中位数列出线性扫描与索引的开销。每轮、每组执行 15,000 次查询，时间包括生成查询与校验结果。所有组的命中编号、比例、法线和穿入深度摘要完全相同。

| 物体数 | 静态视线，微秒 | 静态胶囊，微秒 | 两层胶囊，微秒 | 首次建树含第一次视线，毫秒 |
| ---: | ---: | ---: | ---: | ---: |
| 16 | 0.307 → 0.308 | 0.203 → 0.202 | 0.201 → 0.201 | 跳过建树 |
| 64 | 0.919 → 0.256 | 0.398 → 0.252 | 0.405 → 0.251 | 0.017 |
| 256 | 3.367 → 0.320 | 1.329 → 0.306 | 1.157 → 0.330 | 0.051 |
| 1,024 | 12.964 → 0.421 | 5.523 → 0.365 | 4.254 → 0.467 | 0.143 |
| 4,096 | 53.365 → 0.498 | 24.163 → 0.437 | 22.723 → 1.077 | 0.675 |

[基准程序](../tests/native/bench_queries.c)的三个参数是格子边长、每组查询数和重复数。以下命令在仓库根目录运行，要求 CMake 已启用测试。它测量本机共享求解器，不包含 Jolt、Bid 调用、渲染或浏览器开销。频繁修改整片静态地形、动态刚体占比更高或视线穿过大量重叠包围盒时，成本会增加。

```sh
cmake --build build --target tenon_test_contacts
cc -std=gnu17 -O3 -ffp-contract=off -Inative tests/native/bench_queries.c \
    -Lbuild/lib -ltenon_test_contacts -lm -o build/bench_queries
for side in 4 8 16 32 64
do
    LD_LIBRARY_PATH=build/lib build/bench_queries "$side" 15000 4
done
```
