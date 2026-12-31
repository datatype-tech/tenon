# 帧调试、实体拾取和性能记录

[脚本检查点](script-debug.md)支持按变量值暂停、查看快照和单步执行。网页版显示最近至多 30 个帧间隔的完成速度。WebGPU 按队列完成回调统计，曲线和 CPU 指标仍对应主机提交时间。帧完成不代表屏幕刷新率，冻结和结束时显示相应状态。

Linux 进程异常退出时，可预先保留[私有符号并捕获崩溃位置](crashes.md)，再离线汇总调用栈。

## 窗口

用 F3 开关统计，F6 冻结或继续，F7 前进一步并保持冻结。游戏的暂停菜单和录制文件不会收到这些操作。冻结后仍可关闭窗口。重新开始时，暂停期间的时间不会进入物理模拟。

| 播放器 | 在哪里看 | 单步的意义 |
| --- | --- | --- |
| Linux 完整版 | 左上角显示后端、内部尺寸、各阶段计时、节点和三角形数量、鼠标下的物体编号和深度。暂停时标题栏显示已画帧数 | 互动游戏推进一次 60 Hz 更新。定帧演示、回放或场景推进一帧 |
| Windows 和 Linux 轻量版 | F3 在游戏内显示最近 90 帧的耗时、采样和场景统计。标题栏保留尺寸、帧数和画质参数 | 一次 60 Hz 更新 |
| 网页 | 顶栏调试按钮打开帧时间曲线、Wasm 内存和帧号。手机可点冻结和单步，关闭面板继续运行 | 一次 60 Hz 更新 |

在网页、Windows 和 Linux 轻量游戏里，F6 冻结后可以按 F8 [拍摄当前帧](photography.md)。拍完后仍停在同一逻辑步，F7 可继续单步。

网页可通过 `?debug=1` 自动打开面板。按面板内的下载按钮，保存最近 240 帧以内的计时和内存记录。CPU 耗时包括提交绘制命令的开销，浏览器中的异步 GPU 工作可能稍后才完成。

## 桌面轻量版的帧时间

Windows 的 `game.exe` 和 Linux 的 `game-live` 可在全屏模式使用 F3。柱状图记录游戏更新开始至 HUD 完成的主机耗时。虚线为 16.67 毫秒。柱高按近期耗时调整，超过虚线时变黄，超过两倍时变橙。P95 为最近至多 90 帧中按耗时排序的第 95 百分位。FPS 根据实际连续帧的间隔计算，冻结时暂停显示。

- `Pass` 表示当前采样已覆盖的轮数，`Cached` 表示复用静止画面，`Camera`、`Objects`、`Scene+Cam` 分别表示相机、物件或两者同时[重投影](live-rays.md#追踪移动的物体)。`rays` 是一轮的采样网格尺寸。`tri` 和 `nodes` 是当前提交的三角形和光追加速结构节点数。启用分块网格时显示驻留页、内存和等待页数。
- 用 `--debug` 启动可直接打开面板。F6 冻结后，F3 仍能开关统计。F3 不写入轻量版的 `--capture` 和 F8 照片。游戏自己绘制的 HUD 用 `--no-hud` 控制。
- `--profile` 打印本次平均阶段耗时。`--trace` 按实际绘制的帧写入 Chrome Trace Event JSON，使用新文件名。帧号从 0 开始。`stepBudget` 是分配给该帧的模拟步数上限，回放最后一帧可能用不完。

```sh
./game-live --headless --renderer software --width 1280 --rays 320 \
  --ticks 30 --stride 1 --aa taa --profile --trace runs/atrium.json --capture atrium.png
```

在 Perfetto 中打开文件，展开 `tenon` 帧阶段。`scene` 计入模拟、场景提交和绘制前准备，`bvh` 计入几何比较、加速结构更新和历史检查，`trace` 覆盖光追和场景后处理，`hud` 包括天气叠加、文字和游戏界面。Vulkan 的 `trace` 含设备同步与回读，这些数字都以主机时钟计时。窗口显示、调试面板、拍照和文件写入不计入这四段时间。

### 查看 Vulkan 设备时间

打开 F3、`--profile` 或 `--trace` 时，轻量版还会尝试在所选计算队列上记录[设备时间戳](https://docs.vulkan.org/samples/latest/samples/api/timestamp_queries/README.html)。F3 的 `GPU ms` 一行按毫秒列出发射与着色、缺失像素重建和最终显示处理。开启[阴影降噪与镜头效果](live-rays.md)时，最后一项包含降噪时间。缓存命中可以跳过前两项。缺少时间戳或查询分配失败时仍可正常游戏和记录主机时间。

`trace` 事件的 `args.gpuUs` 使用整数微秒，字段为 `trace`、`fill`、`resolve`。跳过的阶段不写对应字段，整帧没有设备时间时省略 `gpuUs`。`--profile` 按成功读取设备计时的帧数计算平均值，该帧跳过的阶段记为零。设备区间可能重叠，不能直接相加计算 FPS。使用软件 Vulkan 驱动时读到的是该驱动的时间戳。

F3 的 `Buffers` 和 `Write` 分别表示当前存储缓冲容量与本帧写入量。`trace` 事件的 `args.buffers` 提供场景、纹理和画面分项。即使没有 GPU 时间戳也可统计这些数字。字段含义与网页一致，详见[占用和上传量](live-rays.md#诊断显存占用和数据上传)。

### 查看完整版的 GPU 瓶颈

Linux 完整版在 `--trace` 下为 KHR 光追或 Compute 录制 [Vulkan 时间戳](https://docs.vulkan.org/samples/latest/samples/api/timestamp_queries/README.html)。同一帧的所有渲染块合并计时。收完队列已有的完成信号后才读取查询结果，日常运行和只开 `--profile` 时不开启这项采集。

```sh
tenon render --backend vulkan --headless --scene studio --width 960 --height 540 \
  --frames 60 --denoise --trace trace-rt.json -o frame-rt.png
tenon render --backend compute --headless --scene studio --width 960 --height 540 \
  --frames 60 --denoise --trace trace-cs.json -o frame-cs.png
tenon frames trace-rt.json trace-cs.json --metric gpuTrace -o compare.html
```

| 指标 | 对应工作 |
| --- | --- |
| `gpuTrace`、`gpuTiles` | 总光追时间、分块数。分块边缘可能重复采样。 |
| `gpuBuild`、`gpuTexture` | 设备加速结构构建和贴图迁移。CPU 构建的结构没有这项设备耗时。 |
| `gpuFilter`、`gpuGuides` | 降噪、从渲染块收集 HDR、运动和材质引导图。 |
| `gpuComputeThreads`、`gpuFilterThreads` | 设备报告的计算光追和空间降噪着色器调用次数，来自 `args.gpuInvocations`。 |
| `gpuBatches` | 每帧光追分块的队列提交次数，排除场景上传、重建和呈现。 |
| `gpuFilmRead`、`gpuInputUpload` | CPU 读取的有效分块与 CPU 重新上传的重建输入，按 MiB 显示。原始字段为 `filmReadBytes` 和 `inputUploadBytes`。 |
| `gpuInput`、`gpuSR`、`gpuRR`、`gpuDownload` | 重建输入准备、超分或 DLAA、光线重建、重建结果回读。 |
| `gpuGeneration`、`gpuEvaluations` | 帧生成耗时和求值次数。重置历史的求值也占设备时间。 |
| `gpuBlit`、`gpuBlits` | 输出到 Vulkan 交换链的复制耗时和次数。排除仅重绘原帧的请求。 |
| `nvInput`、`nvGpu`、`nvSim`、`nvSubmit` | 驱动报告的输入采样至 GPU 结束、GPU 执行、模拟和提交区间。详见 [DLSS 与低延迟](dlss.md#采集证据)。 |
| `nvDriver`、`nvQueue`、`nvPresentTime` | 可选的驱动、系统渲染队列和呈现区间。 |

`trace` 和 `resolve` 事件的 `args.gpuUs` 使用微秒。窗口显示晚于阶段记录，在下一帧的 `pose` 参数或文件末尾以 `displayGpu` 写入原始帧号和设备计时。低延迟记录通过 `nvPresent` 和 `nvTiming[].id` 匹配。查看器将时间转为毫秒。区间可能重叠，不应与主机耗时相加。只有有效样本参与统计，某帧没有记录时该项留空。

开启 `--trace` 且设备支持 `pipelineStatisticsQuery` 时，使用 [Vulkan 管线统计查询](https://docs.vulkan.org/spec/latest/chapters/queries.html) 逐次记录计算着色器调用。工作组边缘填充、降噪边界重复采样和驱动实现都会影响计数。KHR 光追本身不会写入计算光追计数。没有执行该阶段、设备不支持或读取失败时，指标留空。

### 检查真实帧和生成帧的显示节奏

```sh
tenon render --window --backend compute --present vulkan --frames 90 --width 480 --height 270 --spp 1 --trace run.json -o end.png
tenon frames run.json --metric queueGap -o pacing.html
```

在 Vulkan 窗口启用 `--trace`，完整引擎和 Linux、Windows 桌面导出都能记录每次呈现。打开报告，选择“最长提交间隔”定位峰值。下方的“导出提交明细”按原始帧和提交编号导出 CSV。跳过开头若干帧后，间隔统计排除跨过该边界的样本。

- `sentReal`、`sentGenerated` 和 `sentRedraw` 统计成功提交的真实帧、生成帧与窗口重绘，`sentMiss` 记录跳过和失败。选定的帧生成倍数和提交成功的图像数可分别核对。
- `queueBlock` 累加该帧的呈现调用耗时，`queueGap` 为连续调用开始时间的最大间隔。两者都排除窗口重绘。
- 驱动支持 [VK_GOOGLE_display_timing](https://docs.vulkan.org/refpages/latest/refpages/source/VK_GOOGLE_display_timing.html) 时，`seenImages` 统计收到实际显示时间的图像，`screenGap` 记录最长显示间隔。查询异步返回，尾帧可能还没有回报。无回报时留空。
- 对每个交换链内连续成功提交的图像，报告分别计算提交与显示的间隔分布，单位为毫秒。切换交换链、跳过、重绘和丢失样本都会中断间隔。两套时间戳使用独立时钟，不可直接相减来估算输入延迟。
- 原始数据放在 `trace` 事件参数和文件顶层的 `pacing` 字段里，单位为微秒。通过 `swap` 和 `id` 配对异步回报。每批最多保留 64 次提交，长时间暂停时先淘汰最旧记录，并显示丢失数。

## 离线比较两次运行

Vulkan 第一次光追的 `trace` 事件可含 `pipelines`。帧分析显示启动时创建的管线数、驱动返回有效反馈的条数、读入的字节、应用缓存命中数和已测创建时间。仅统计有效反馈里的命中和耗时。驱动支持的反馈可能覆盖部分管线，读入缓存也可能没有命中。参见[本机管线缓存](build-cache.md)。

在[发布工作台](studio.md)点“帧分析”，或直接打开 SDK 的 `share/tenon/editor/frames/index.html`。把一份或两份帧记录拖到页面上。网页版按 F3 再点“导出”获取 `tenon-frames.json`。桌面用 `--trace run.json` 录制。网页最多保留最近 240 帧。单个输入限 64 MiB，文件在本机解析。

用 `tenon frames` 生成可单独打开的 HTML。只给 `-o` 时生成空白分析工具。传入记录时，网页会内嵌原始数据和文件名，包括游戏名和已记录的拾取结果，分享前请核对。查看时无需联网。输出文件名须未被使用。

```sh
./build/bin/tenon frames -o viewer.html
./build/bin/tenon frames run.json -o run.html
./build/bin/tenon frames tenon-frames.json run.json --metric resident -o compare.html
```

- 选择指标后点“定位峰值”。拖动图表、点左右按钮或在图表上按 ← →、Home、End 选择一帧。跳过开头若干帧可以分开观察初始加载和稳定阶段。长记录每列保留峰值。选择和统计始终使用原始数据。
- 橙色柱表示主记录，青线表示对照。网页从 1、桌面从 0 开始编号，按各自从启动起的绘制序号对齐。面板保留源文件帧号。若两端每帧推进的游戏步数不同，同一绘制序号可能对应不同的游戏状态。对比前尽量固定输入、绘制间隔、视口和画质。
- 主记录按所选范围统计，对照只统计在该范围内有对应帧的部分。未上报的值留空，P95 为有效值升序排列后第 `ceil(0.95 × 有效帧数)` 项。“导出 CSV”写出主记录所选范围，每帧一行。
- `--metric` 可选 `host` 主机阶段耗时、`interval` 网页绘制间隔、`gpuTrace`、`gpuFill`、`gpuPost` 三段设备耗时，`triangles` 三角形数、`resident` 驻留页、`decoded` 解码缓存、`received` 已下载网格块字节、`buffers` 计算缓冲、`written` 主机写入和 `wasm` 线性内存。缺少对应字段时自动选择可用项。
- 网页记录的主机耗时含提交命令，桌面 Vulkan 的耗时还可能包含同步与回读。两者不适合直接推算跨平台性能差距。计算缓冲只包括引擎记录的分配，详见[实时采样](live-rays.md)。

## 观察光追材质与几何

网页、Windows 和 Linux 轻量播放器按 F9 切换视图。桌面轻量版按 F1 可选调试视图。网页的 F3 面板提供相同的菜单，可直接用触屏选择。冻结时用 F7 单步显示所选视图。也可用 `?debug=1&view=normal` 启动，或将参数传给桌面游戏。

```sh
./game-live --headless --ticks 2 --width 800 --height 450 --no-hud \
  --view depth --probe 400,225 --capture depth.png
```

| 视图 | 看什么 |
| --- | --- |
| `beauty` | 游戏的正常画面 |
| `albedo` | 贴图与材质相乘后的线性基础色，以平方根曲线显示 |
| `normal` | 世界空间着色法线，XYZ 分别映射到 RGB，包含法线贴图 |
| `depth` | 沿镜头前向的深度 Z，显示亮度为 `8 / (8 + Z)`，近亮远暗 |
| `roughness`、`metallic`、`ao` | 粗糙度、金属度、材质遮蔽，越亮数值越高。无 AO 贴图时遮蔽系数为 1 |
| `triangles` | 按命中三角形编号赋色。可观察细节层级切换，换页或换模型后编号可能改变 |
| `objects`、`materials` | 按物体编号、材质槽位分别着色。多件物体可以共用材质，同一物体也可以使用多种材质 |
| `uv0`、`uv1` | 将两套原始纹理坐标的小数部分显示为红、绿。负值按循环取小数，缺失的第二套坐标为黑色 |
| `emission`、`opacity` | 自发光经色调映射显示。不透明度用灰度表示，完全透明的表面会穿过，显示背后的命中 |

使用虚拟贴图的项目可以在[帧分析里定位缺块](mip-streaming.md#在帧分析里定位缺块)，核对选中位置实际采样的精度层。

例如检查一块局部模糊的地面，可用 `objects` 确定实例，再切到 `materials` 排查材质边界，用 `uv0` 和 `uv1` 看坐标是否连续。这里显示的是网格坐标，各贴图还可有自己的纹理变换。打开 `--probe X,Y` 或冻结拾取可查看未取小数的 UV 值。颜色使用编号的哈希，在极端情况下会重色，判断具体对象应读拾取值。

`object` 与 [Mesh.object_id](../engine/render/mesh.bid) 一致，包含实体槽位和代数的低 8 位，0 保留给背景。网格换页、重新排序或改变层级细节时，同一实例仍保留编号。槽位反复回收后可能重复，跨关卡、存档或联网时应使用项目自身的稳定标识。

属性图复用游戏相机、光线求交和材质采样。背景为黑色，显示最前方可见的表面，包括透明材质。观察时会跳过光照、粒子、景深、调色、抗锯齿和滤镜。采样宽度与静止细化仍生效。HUD 仍可叠加，纯场景图使用 `--no-hud`。F8 拍照使用单独的光追相机。

### 定位某一个像素

网页上建议先用 F6 冻结，等待画面稳定，在 F3 面板点“拾取像素”，再点游戏里的目标位置。拾取时可用 Esc 取消。导出 JSON 会记录最后一次拾取结果 `probe`，各帧的 `scene` 包含当时的视图、三角形数和 BVH 节点数。

桌面轻量版按 F3 打开统计，再按 F6 冻结。移动鼠标时，金色准星和下方信息卡会跟随像素更新，不推进游戏。`Tri`、`Mat` 为三角形和材质编号，`Z` 为相机深度，`R` 和 `M` 分别是粗糙度与金属度。`World`、`Normal` 和 `Albedo` 分别给出世界坐标、着色法线和线性基础色。下方还会显示自发光、两组 UV、物体编号、材质遮蔽 AO 和不透明度 A。F7 只推进一个模拟步。桌面还可用 `--probe X,Y` 在退出时输出末帧结果。交互拾取不会改写这个指定点。坐标以输出画面的左上角为原点，从 0 开始。

拾取沿最后提交的相机向目标像素中心发射一条 CPU 射线，使用提交给 GPU 的同一棵 BVH。它会跟随凸透镜变形，忽略界面、抗锯齿抖动、光圈和历史颜色。结果包括命中编号、材质槽位、深度 Z、世界位置 P、世界法线 N、线性基础色 RGB、粗糙度 R 和金属度 M。网页导出的 `probe` 还包含 `object`、`opacity`、`uv0`、`uv1`、`emission` 和 `ao`。刷新很慢时，显示器可能还在展示更早的帧。若点到背景，则显示未命中。可用[浏览器拾取测试](../tests/portable/probe.mjs)核对冻结、拾取与切换视图的记录。

## 双击查看一份离线报告

![离线帧检查器选中雕像，可查看表面材质和帧耗时](media/inspector.png)

自建项目可运行 `tenon studio 工程目录`，在[工作台](studio.md)的「帧调试」中选择输入和帧数，点「捕获帧报告」后直接检查游戏的最后一帧。以下命令适用于独立场景。

```sh
./build/bin/tenon render --scene meridian --quality live --width 832 --height 468 \
  --frames 6 --pick 361,188 --inspect build/courtyard.html -o build/courtyard.png
```

用支持 `DecompressionStream` 的浏览器打开 `courtyard.html`。HTML 内含最后一帧的场景图、像素数据、场景树和每帧计时，无需启动 HTTP 服务。完整 Linux 游戏的 `bin/game` 同样支持这个选项。报告不包含游戏 HUD。对外分享前请检查实体的自定义属性。

- 单击画面查看对应物体的轮廓、世界位置、材质、深度和实际表面采样值。场景树中选择的实体可能被遮挡或在视野外。
- 数字键 **1–7** 依次切换最终画面、深度、法线、反照率、粗糙度、运动和对象 ID。按 **/** 搜索名称、类型或编号，**Esc** 清除选择。
- 在耗时图上点选、拖动、用左右键移动，或直接定位最慢帧。这里切换的是计时数据。需要查看较早的场景时，用同一份回放和 `--frames N` 重新截取。
- **导出 JSON** 保存原始场景快照及命令行指定的拾取点。需要精确对照其他通道时用 `--aov-dir` 生成浮点 PFM。

主图保留输出分辨率。辅助网格最多保留 2,359,296 个样本，超过时均匀降低采样密度，底栏标明两种尺寸。网格中保留整数对象 ID 和浮点深度。法线、反照率和粗糙度量化为 8 位，运动为有符号 1/16 像素。命令行 `--pick` 始终读取原始内部像素。

## 用完整 Linux 客户端复现并定位一帧

```sh
T=./build/bin/tenon
$T render --scene studio --backend cpu --width 640 --height 360 \
    --pick 310,185 --inspect build/ball.json -o build/ball.png
$T play --game voyage --headless --demo --backend cpu --quality live \
    --frames 60 --record build/route.tnr --trace build/route.json -o build/route.png
$T play --game voyage --headless --replay build/route.tnr --quality live \
    --debug --inspect build/sea.json --pick 175,128 -o build/overlay.png
```

Linux 完整版的 `--inspect` 和 `--pick` 读取无窗口渲染的最后一帧。坐标从输出画面左上角的 (0,0) 起算，未指定时读中心。经过重建或超采样时，记录的是映射到内部渲染分辨率的像素中心。拾取使用渲染辅助通道，忽略字幕、HUD 和景深虚化。

- `pick` 含物体编号、实体句柄、名称、材质索引、视空间深度、世界法线、线性反照率、粗糙度和运动向量。物体编号为零时通常是背景。句柄 -1 表示无法关联当前场景树中的实体。
- `materialTable` 给出材质的基色、金属度、粗糙度、透射率、折射率和自发光常量。纹理和法线贴图的效果可从像素拾取结果核对。
- `entities` 保存树中每个实体的父节点、种类、可见状态、属性及行优先 3×4 局部和世界矩阵。编号用于对照同帧的 ID 通道，跨帧引用实体应使用带代数的句柄。
- `--trace` 逐帧写出 Chrome Trace Event JSON，可在 Perfetto 导入。按阶段记录 CPU 侧经过时间，含同步和传输。帧索引从零开始，只统计实际绘制的帧。无窗口游戏为此会画出所有帧。
- `--profile` 只打印平均阶段耗时。`--debug` 会把面板绘入最终 PNG 和视频。线性 PFM 和辅助通道不含面板。轻量版加 `--debug` 可在退出时打印尺寸和帧数。

诊断文件需要新路径。引擎会创建父目录，成功结束后才发布各个文件。长时间跟踪会持续占用磁盘，建议使用 `--frames` 或回放限定记录长度。
