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

## 48 kHz 主输出处理

[对照程序](../tools/audio_bench.c)将 1 秒输入送进 16 个节点，包含均衡、压缩、延迟和并行混合。它使用单线程进程 CPU 时间，计入输入填充和节点计算，不包含文件解码、声卡缓冲或游戏逻辑。

```sh
cc -std=c17 -O3 -Wall -Wextra -Werror -DTENON_PORTABLE -Iportable/src -Inative \
  tools/audio_bench.c native/audio/process.c native/audio/program.c -lm -o /tmp/tenon-audio-bench
/tmp/tenon-audio-bench /tmp/tenon-audio.pcm
```

每次测试指定一个新的输出路径。首轮保存三种布局的交错 float32 样本供 `cmp` 校验。交替执行两版各五轮，每轮预热一次，计入七次，合计各 35 次。下表为这台机器上处理一秒音频的中位数。

| 声道 | 逐样本调用 fmin / fmax | 内联幅度限制 | CPU 时间降幅 |
| --- | ---: | ---: | ---: |
| 双声道 | 13.388 ms | 8.056 ms | 39.8% |
| 5.1 | 35.948 ms | 10.820 ms | 69.9% |
| 7.1 | 46.055 ms | 11.953 ms | 74.1% |

三种布局合计 3,072,000 字节，输出逐字节一致。自动化用例 `audio.processors` 另行检查声道配对、延迟线边界、坏参数与清空历史。

## 读取流送开销

完整 Linux 和轻量桌面播放器都能用 `--trace 采样.json` 记录帧事件。用 `tenon frames 采样.json -o 帧分析.html` 打开离线报告，对照镜头过界时的光追耗时、区域读取、几何页驻留、淘汰次数与纹理层级。重放时换用新文件名。原始文件中的时间单位为微秒，字节数按 1024² 换算成 MiB。

- `trace.args` 里的 `pageReads`、`pageEvictions` 和 `regions.readBytes` 是累计值。两帧相减可得期间开销。纹理统计只取当前场景绑定的图集。
- `buffers.textureWritten` 和 `textureCopied` 区分本帧主机上传与设备内复用。完整 Vulkan 还给出 `pool.written`（顶点写入）、`binding`（单缓冲限制）和 `fixed`（不可回收缓冲）。这些只涵盖引擎记录的缓冲区。
- 驱动支持堆预算查询时才显示 `heapBudget` 和 `heapUsage`。它们是驱动估算，包含引擎计数之外的占用。工具会忽略旧报告缺少的指标。

### Vulkan 加速结构对照

`--trace` 在 KHR 光追的 `trace.args.geometry` 中记录本帧实例数、构建与复用的面数、淘汰数、离场缓存字节和顶层复用状态。帧分析器里 `rtBuiltFaces` 包含原位更新，`rtRefit=1` 可以区分这种情况。全部复用时可能没有 GPU 构建时间戳。分组策略和内存限制见[跨区复用光追加速结构](regions.md#跨区复用光追加速结构)。

```sh
cmake --build build --target tenon_geometry_test
ctest --test-dir build -R '^vulkan.geometry$' --output-on-failure
TENON_SINGLE_BLAS=1 build/bin/tenon_geometry_test --benchmark > whole.csv
build/bin/tenon_geometry_test --benchmark > grouped.csv
```

基准每次提交 8 块地形，共 65,536 个三角形。每段预热三次，记录十五次。四段依次为顶点不变、反复切换最后一个区块、持续修改最后一个区块和全部区块持续变形。`ms` 含差异检查、顶点上传、结构构建和等待队列完成。`cpu_ms` 是进程所有线程的 CPU 时间，多线程时可以大于经过的时间。测试不含着色、显示和模型解码。用同一驱动和线程数交替运行，比较分段中位数，最终仍应实测完整游戏的帧时间。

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

跨平台的加速树、画面收敛、流送和碰撞测试见[轻量客户端性能与画质测量](performance-portable.md)。
