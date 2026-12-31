# 在 Tenon 里启用和验收 DLSS

完整 Linux x86-64 客户端使用 Vulkan，可与 [Linux Live](live-dlss.md) 共享同一个 NGX 模块。Windows x64 使用对应的 DLL。默认 SDK 不包含厂商运行库，网页沿用 WebGPU 或软件渲染。编辑器里的项目设置会保存到 `assets/tenon.graphics.json`。[本机渲染面板](ide.md#在完整客户端比较画质)可以在完整构建上检查启动条件、用当前草稿渲染并与基准对比。

## 选择构建和显卡

先按[可选 NGX 构建](upscaling.md#可选-nvidia-ngx-构建)准备已获准使用的 SDK、运行库和项目 UUID。头文件需要同时覆盖 SR、DLAA、RR 和 DLSS-G。默认构建不依赖 NVIDIA SDK。NVIDIA 的[产品介绍](https://developer.nvidia.com/rtx/dlss)和[SDK 仓库](https://github.com/NVIDIA/DLSS)可用于核对运行环境与功能。

### 使用安装好的 Linux 客户端

默认 Linux x86-64 Vulkan 构建已启用模块加载。按[编译模块](live-dlss.md)的步骤单独构建 `libtenon_ngx.so`，再运行以下命令。独立构建模块时无需重新编译引擎。

```sh
export TENON_NGX_MODULE_PATH="$PWD/modules/libtenon_ngx.so"
T="$PREFIX/bin/tenon"
"$T" --list-devices
"$T" --backend nvidia --dlss quality --width 1920 --height 1080 --dlss-info
```

- 完整客户端优先使用上述绝对文件路径。变量为空时，查找实际可执行文件同目录的 `libtenon_ngx.so`。只使用可信的模块。运行库路径另用 `TENON_NGX_RUNTIME_DIR` 指定。
- 轻量客户端按每张显卡的扩展、图像格式、描述符上限及显示队列选择设备。首选卡缺少必需能力时，继续检查下一张。多卡日志里的 `missing device extension` 只描述该行列出的显卡。最终选用的设备见 `Tenon NGX: selected`。低延迟设为 `auto` 时允许关闭，显式指定 `on` 或 `boost` 时要求设备同时支持 NV 低延迟扩展、呈现 ID 和时间线信号量。
- `NGX module detected` 表示找到了可读的普通文件。列设备时不会加载它。实际请求会检查模块接口、设备扩展、显卡厂商、驱动及功能。单个进程中只有一个设备能同时使用此模块。
- 在同一环境启动桌面编辑器后，可用「检查 NGX 启动」测试草稿设置。选用 `prefer` 时允许启动失败后保留项目设置，强制请求不满足条件时返回 77。

### 在桌面编辑器试用五个档位

1. 用本机 SDK 打开有 `.tnm` 关卡的项目，在画质设置选择「本机渲染」。把后端切到 NVIDIA DLSS，选择对应的设备、输出宽度和呈现方式。
2. 点「检查五档」。编辑器逐个尝试质量、均衡、性能、超级性能和 DLAA，保留当前草稿的光线重建选项。离屏检查关闭帧生成和 Reflex，窗口检查保留帧生成请求。DLAA 始终使用原生分辨率。
3. 检查通过后点一档，再点「渲染」。试用期间不写入工程。继续对比可用「设为基准」保留画面。改变条件后，已经绘制的画面会标记为「上次渲染」。
4. 点「记录」下载 `Tenon-NGX.json`。记录区分模块存在、成功创建会话和逐帧重建。实际渲染后会核对档位、RR、动态范围、每帧的输入和输出尺寸、重置次数。窗口模式还会核对生成帧与真实帧的显示顺序和可用的 Reflex 标记。硬件延迟数值与全套发布验收见[采集证据](#采集证据)。

如需在同一关卡依次绘制各档位，使用[多档实测](frame-comparison.md#对同一份草稿实测多个后端)。可用 CPU 或 Vulkan 作基准，比较渲染阶段耗时、末帧 SSIM 和局部误差。

新版模块或链接 SDK 的构建在启用 `TENON_NGX_TRACE=1` 时按请求分别输出 `capability=sr`、`rr` 和 `fg`。其中 `available` 表示驱动报告该功能可用，`update` 表示驱动需要更新。两者用 1 表示是，0 表示否，−1 表示查询不到。最低驱动版本只有在主、次版本都成功返回时才会显示。版本记录为 0.00 时表示未知。检查失败可先查看 `query` 查询错误或 `init` 初始化结果。

新版模块在创建成功且启用跟踪时，按运行库可用的回调输出 `vram=sr` 或 `vram=rr` 的 `allocated` 字节数。这里是该类重建功能的驱动统计，可能包含其他会话和缓存。开启帧生成时，`vram=fg` 的 `estimated` 是按最大输入范围、输出尺寸和图像格式估计的需求。两个值不能相加当成整卡用量，也不表示峰值。查询失败时保留结果码，用 `unknown` 表示没有读数。桌面编辑器和验收矩阵会换算为 MiB，导出的 JSON 保留字节数。

检查结果只适用于当前机器和参数。启动成功不能证明真实帧已正确渲染。设备或运行库不可用时，请展开「设备与运行日志」查看原因。导出的记录不包含工程草稿或原始日志。

### 逐帧检查

在「本机渲染」中选 8 帧、640 宽和「逐帧环绕」，开启「逐帧检查」再渲染。该功能也能配合 CPU、Vulkan 计算和 Vulkan 光追使用。

- 点击缩略图或拖动进度条定位。画面上的帧号从 1 开始。播放每 400 毫秒切换一张，便于慢看遮挡、细线闪烁和拖影。下方显示入选帧的内部尺寸和渲染耗时。
- 选择「与上一张对比」查看运动变化。两张之间可能隔了多帧。选「设为基准」保留整组，再换档位重新渲染。对比基准时只配对同一关卡、相同尺寸和相同帧号。请保持相机运动和场景内容一致。
- 「差值 ×4」把两个 PNG 的 RGB 各通道绝对差放大四倍显示。MAE 是放大前每通道的平均绝对误差，范围 0 至 255。像素变化占比统计至少一个通道发生变化的位置。两项都不直接衡量画质。
- 「PNG」导出选中原图。「序列 ZIP」包含抽样原图和 `review.json`。文件名和索引从 0 开始，对应完整性能记录中的 `frame`。包内不含项目路径、草稿和驱动日志。

引擎仍会绘制所有真实帧。默认只保存首尾和中间抽样的实渲画面，最多 16 张、合计不超过 8,388,608 像素。

开启画质配置中的帧生成，选择 NVIDIA DLSS、本机窗口和逐帧检查，才会出现「采集插帧」。需要支持所选模式的驱动、NGX 模块和显卡。

- 回看顺序与呈现顺序一致。例如 `#2 G1/2` 是第 2 张实渲帧之前的两张插帧中的第一张。自适应模式可能改变插帧数。首帧、暂停和重置历史时不补占位图。
- 只采集入选实渲帧紧邻的前置插帧。实渲帧的上限保持不变，所有图像合计最多 32 张、16,777,216 像素。自适应按 6 倍预留。输出过大时请降低预览宽度。
- 与基准比较插帧时，还要求插帧序号和该间隔插帧总数一致。ZIP 中的 `frame_000001.g1.png` 对应以上示例，记录给出 `slot` 和 `slots`。插帧没有独立实渲耗时和输入分辨率，两者均为 `null`。
- 读回和 PNG 编码会改变帧间隔，也可能影响自适应倍数。测帧率时请关闭逐帧检查。文件只记录生成图像，无法证明显示器实际扫描顺序或端到端延迟。

命令行可用 `--sequence DIR --sequence-stride 4` 每隔 4 帧保存一次并保留末帧。配合 `--from-frame` 时从指定的起始索引计数。省略步长会保存所有渲染帧。要同时导出插帧，在启用 `--window --dlss on --frame-generation 3` 的 PNG 序列命令中加 `--sequence-generated on`。命令行序列没有编辑器的张数限制，建议使用新的输出目录以免混入旧帧。

### 离线回看帧序列

桌面和网页编辑器都能在项目菜单点「打开帧序列」，也能从画质面板点「帧序列」。拖入上一步导出的 ZIP，或点「打开序列」。文件只在当前浏览器中读取，不写入工程。关闭对话框就释放当前序列和基准。

可以同时拖入两份输出尺寸、相机模式、实渲总帧数和采样频率一致的普通序列。默认以第一份为基准。同一次游戏库录制若保留了原名，程序会自动把原生帧放在基准侧。点「互换」调换两侧。文件名只决定展示顺序，不能保证两个文件来自同一局。配套实渲基准仍需核对原序列摘要和逐帧时刻，不能互换。

若两份记录使用不同采样频率，先打开一版并点「设为基准」，再打开同尺寸的另一版。比较以实渲帧号、插帧位置和插帧数量为准，缺少相同位置时只显示当前图。离线文件不包含本机关卡路径，请确保两次拍摄使用相同关卡、镜头和输入。计时不完整时只统计带记录的样本。

单份 ZIP 最多 64 MiB。请保留原始 ZIP。编辑器核对文件名、CRC、尺寸、帧序和像素预算，拒绝重新压缩、额外文件或不完整的序列。这些检查不能证明文件由某台显卡生成。

### 整段对比

先固定一段基准，再渲染或导入一段相同尺寸的序列。展开「整段对比」，点「计算差异」。点最大误差帧的编号可以跳回检查，配合「差值 ×4」看具体的变化位置。「JSON」保存逐帧配对、汇总和未配对的帧号，不含图像或本地路径。

- 默认按实渲编号和插帧位置配对。例如 2 张插帧中的第一张只匹配另一组相同编号、相同位置和相同插帧数量的图像。
- 如果基准是更高频率的实渲序列，选择「实渲基准 2×」至「实渲基准 6×」。两段的第一帧必须在同一时刻，且基准时间步恰好为当前实渲时间步的相应分数。例如两段都从 0 秒开始，当前 30 fps，基准 90 fps，选 3×。当前 `#2 G1/2`、`#2 G2/2` 和 `#2` 分别匹配基准的实渲 `#2`、`#3` 和 `#4`。不满足整数时间格的插帧以及未保存的基准帧会跳过。
- 倍率只描述采样间隔。比较前请核对相机、模拟时间、曝光和抖动条件。不同输入序列即使画面尺寸相同，指标也不代表同一个场景的重建质量。
- MAE 是每个 RGB 通道绝对差的平均值。PSNR 根据全部匹配通道的均方误差计算，峰值取 255。完全相同的图像显示 ∞，JSON 中记为 `null`。变化率按至少一个 RGB 通道不同的像素计。
- 「时序」比较相邻采样间的 RGB 变化量，取两段变化之差的绝对均值。计算会跳过未配对和跨越缺失实渲帧的间隔。分组由后一个样本决定，缺少连续帧时显示横线。该指标没有做运动补偿。

在本机渲染面板打开「逐帧检查」后，还能[同步生成高帧率实渲基准](frame-comparison.md#在本机同步生成基准)，自动调整帧数和逐帧环绕角度，并分别导出两段录制。

展开「分析区域」后可框选画面，检查区块 SSIM 和最大色差位置，点击热图跳到对应帧。命令行 `tenon qualify score Current.zip --reference Base.zip -o Report.json` 提供相同的分析区域和时间网格。详见[定位帧序列中的画面误差](frame-comparison.md)。

### 使用直接链接 SDK 的构建

```sh
T=./build-ngx/bin/tenon
"$T" --list-devices
"$T" verify --backend nvidia
"$T" --backend nvidia --device 0 --dlss balanced --width 1920 --height 1080 --dlss-info
"$T" --backend nvidia --device 0 --dlss dlaa --dlss-rr on --width 1920 --height 1080 --dlss-info
```

`--plan` 只给出预算估计。`--dlss-info` 会尝试创建所选功能，显示 NGX 协商的输入与输出尺寸，随后释放设备。它不会求值、创建真实窗口或测量帧率。显式请求不支持的配置返回 77，互相冲突的参数返回 2。

| 目标 | 命令行 | 项目选项 |
| --- | --- | --- |
| 允许或优先使用 | `--dlss on`、`--dlss off` | `dlss` 取 `available`、`disabled` 或 `prefer` |
| 重建档位 | `--dlss quality`、`balanced`、`performance`、`ultra-performance`、`dlaa` | `dlss_mode` 同名字符串 |
| 动态输入 | `--dlss-target 60` | `dlss_target` 取 0 或 30 至 1000 的整数，单位为实际渲染帧/秒 |
| 超分模型提示 | `--dlss-model default`、`J`、`K`、`L`、`M` | `dlss_model`，关闭光线重建时使用 |
| 光线重建 | `--dlss-rr on` 或 `off` | `ray_reconstruction` 布尔值 |
| 光线重建模型提示 | `--rr-model default`、`D`、`E`、`F` | `rr_model`，启用光线重建时使用 |
| 帧生成 | `--frame-generation off`、`auto`、`2x` 至 `6x` | `frame_generation` 取 0、字符串 `"auto"`、整数 2 至 6 |
| 自适应目标 | `--frame-target 144` | `frame_target` 取 0 或 30 至 1000 的整数 |
| 低延迟 | `--reflex auto`、`off`、`on`、`boost` | `reflex` 同名字符串 |
| 桌面窗口 | `--present auto`、`vulkan` 或 `surface` | 由玩家在启动时指定 |

可手动设置 `--dlss on --render-scale 0.5`。输出至少 32 × 32，单边比例 0.333 至 1，最终须落在运行库给定的范围。手动比例与显式档位互斥。原生 DLAA 要求输入和输出尺寸相同。模型选项传入 NGX 创建参数，驱动可能采用其他模型。参见 NVIDIA 的[超分枚举](https://github.com/NVIDIA/DLSS/blob/main/include/nvsdk_ngx_defs.h)和[光线重建枚举](https://github.com/NVIDIA/DLSS/blob/main/include/nvsdk_ngx_defs_dlssd.h)。

## 动态输入分辨率

```sh
"$T" --backend nvidia --dlss quality --dlss-target 60 --width 1920 --height 1080 --dlss-info
"$T" --backend nvidia --dlss quality --dlss-target 60 --dlss-rr on --scene gallery \
  --width 1920 --height 1080 --frames 120 --orbit 7 --trace Range.json -o Range.png
```

画质面板的「真实渲染目标」只计算引擎绘制的帧。0 固定输入，正整数会启用自动缩放。`--frame-target` 则只控制自动帧生成的目标刷新率。两项可以独立设置，建议先关闭帧生成并测量实际渲染开销。

- 按驱动返回的建议尺寸分配输入面，保存同一组资源和 NGX 实例。缩放时只更新左上角有效区域。宽度下限同时受驱动两个轴和输出宽度的三分之一约束，相机投影保持输出宽高比。
- 引擎从场景提交前计时，到重建完成为止。持续超预算至少六帧会降低输入分辨率，恢复时至少观察十六帧。超过一秒的停顿清空耗时估计。缩放保留运动向量和重建历史，切镜或改动过滤设置仍可触发历史重置。
- DLAA 和手动比例沿用固定尺寸，显式传入冲突的正目标会报错。某些显卡、模型、分辨率或档位没有可用的缩放区间，严格请求返回 77。固定资源仍会占用最高档显存，降低输入尺寸不会按比例减少全部重建开销。
- `--trace` 在每个光追事件记录 `filmWidth`、`filmHeight`。用 `tenon frames Range.json --metric rays -o Range.html` 查看各帧大小。需要逐帧一致的回归图时使用固定输入。

## 窗口和帧生成

```sh
"$T" --backend nvidia --scene gallery --width 1920 --height 1080 --window \
  --dlss quality --dlss-rr on --rr-model F --frame-generation 2x \
  --present vulkan --reflex on --frames 180 --trace Gallery.json -o Gallery.png
"$T" --backend nvidia --scene gallery --width 1920 --height 1080 --window \
  --dlss balanced --frame-generation auto --frame-target 144 --frames 180 -o Adaptive.png
```

- 真实帧按顺序执行游戏、光追、重建、色调映射、HUD 和显示。帧生成使用带界面和不带界面的输入、投影深度、运动与相机矩阵。第一帧、相机切换及中断后的重新启动只更新历史。其余相邻真实帧之间最多插入倍率减一帧。截图、录制和游戏逻辑按真实帧计算。
- 在游戏的 `draw` 中，调用 `capture.render` 之前设置 `capture.interpolate=!paused`。菜单、加载页和单步调试可只提交真实画面，保留超分与光线重建。恢复后首帧用于重建插帧历史。相机跳切仍需调用 `native.render.reset_history` 清除所有时域历史。
- 自动倍率采用 Tenon 自己的调度算法。使用真实帧耗时滑动平均、迟滞与设备支持上限，可降至 1 倍。0 Hz 跟随当前显示器，读取失败时按 60 Hz。目标是调度参考，无法保证每次刷新都有新画面。NVIDIA 的 [Streamline 指南](https://github.com/NVIDIA-RTX/Streamline/blob/main/docs/ProgrammingGuideDLSS_G.md#63-enabling-dynamic-multi-frame-generation)将官方动态多帧生成限定在 D3D12。这里由 Tenon 直接调用 Vulkan NGX，逐对选择倍率。
- Vulkan 窗口通过交换链直接显示已准备好的中间帧和真实帧。`surface` 路径需要读回。低延迟 `auto` 随帧生成尝试启用，`on` 和 `boost` 要求驱动支持 Vulkan 低延迟和呈现 ID。需要确认实际显示路径时指定 `--present vulkan`。
- SR、DLAA 和光线重建将线性 HDR、像素运动向量和投影深度从追踪分块直接复制到设备图像。启用空间降噪时只复制分块的有效区域。光线重建还读取漫反射和镜面反射颜色、法线粗糙度与反射距离，并关闭引擎额外的降噪。
- 未经 CPU 改写的输入省去 HDR 与引导面的全帧上传暂存。按 SR 或 DLAA 每像素 28 字节、光线重建每像素 80 字节计算，不计分块临时存储与对齐。调色等操作只重传改过的 HDR，改写几何信息时再分配对应的辅助缓冲。
- 只输出重建画面时可以跳过每像素 64 字节的原始帧主机副本，多个追踪块合并提交。开启 AOV、拾取、调试层、原片录制或需要 CPU 的效果时恢复原始帧。检查输入和输出时要分别看原始帧、重建输入与重建输出三段数据量。
- GPU 在重建后检查线性 RGB 是否有限，同时执行曝光、色调映射和 sRGB 编码。主机读取一个 4 字节状态值。未加 FXAA 和显示滤镜的 Vulkan 窗口可以直接呈现场景与游戏界面。没有界面时，帧生成的两路只读颜色输入共用同一张设备图像，省掉两次整帧复制。窗口重绘会复用真实帧。
- PNG、视频、读取显示像素、显示滤镜和 SDL 表面按需读回每像素 4 字节的显示图。PFM、线性取样和改变显示变换按需读回每像素 16 字节的浮点图。两种读取都按帧缓存。CPU 合成界面时，帧生成单独保留绘制界面之前的背景。界面和中间帧不污染原始 HDR。
- Vulkan 界面把矩形、字形和精灵按 16 × 16 像素分块，按绘制顺序在 GPU 上做整数混合。首次插帧或真实帧提交同时完成合成。输入不变时跳过绘制数据上传。原始色调映射图保留给帧生成。绘制列表超过 16 MiB 或 16384 条、资源不足或设置 `TENON_DLSS_CPU_HUD=1` 时，按原顺序在 CPU 合成。
- 设备无法建立显示管线时沿用 CPU 映射。设置 `TENON_DLSS_CPU_DISPLAY=1` 可主动选择这条路径。GPU 映射使用单精度，与 CPU 双精度的末位舍入可能不同。对照时检查原始浮点图，并记录驱动与模型。
- [帧分析器](debugging.md)的 `gpuFilmRead`、`gpuInputUpload` 和 `gpuOutputRead` 分别显示原始帧回读、重建输入上传和重建输出回读的有效数据量。不含帧生成输入、重复边界、状态字或总线协议开销。用 `--trace` 对照 `gpuBatches`、`gpuTrace`、`gpuTone` 和 `gpuDownload`。`gpuHud` 记录界面合成耗时，`gpuHudUpload` 统计实际写入的绘制数据块。输出读回和界面合成可能出现在帧末的 `displayGpu`。

### 粒子和界面

火花与烟雾没有独立的网格运动向量。带粒子的追踪帧会从光学积分中提取可见贡献，生成输入大小的单通道二值图，作为 SR、DLAA 或 RR 的 `BiasCurrentColor` 输入。遮挡物后面的粒子不触发提示。掩码在设备上按需分配，每个输入像素 4 字节。没有粒子、引导面被主机改写或分配失败时不传。该提示能否降低拖影取决于驱动和模型，验收时应检查镜头移动中的细节。参见 NVIDIA [DLSS 编程指南](https://raw.githubusercontent.com/NVIDIA/DLSS/d489595a8c5cb19c7a8d770b0cb5bc198cc99018/doc/DLSS_Programming_Guide_Release.pdf#page=40)。

支持 [NGX 界面重组参数](https://github.com/NVIDIA/DLSS/blob/main/include/nvsdk_ngx_defs_dlssg.h) 的构建默认额外提供 R8 透明度。矩形、精灵和字形逐层累积覆盖率，直接改写显示像素按不透明处理。纯场景连续帧复用空白掩码。设置 `TENON_DLSS_UI_ALPHA=0` 可只传最终颜色和未合成界面的背景，适合做兼容性对照。

`vulkan.ngx_archive` 用带序号的测试图样检查插帧的保存顺序和暂停、重置时的空档。`vulkan.ngx_client` 用专用测试模块检查全客户端的图像格式、HDR、运动、深度、材质、粒子偏置、界面透明度、暂停和恢复。它在软件 Vulkan 上也能运行，输出测试图样，不运行推理。`render.ngx_arguments` 在真实 SDK 头文件上检查调用参数。`vulkan.particle_bias` 与 `compute.particle_bias` 对照遮挡、采样、分块边界和动态子矩形。它们不能替代支持 DLSS 的实体设备测试。

## 采集证据

```sh
"$T" qualify run --dlss-suite --device 0 --build candidate --evidence \
  --require rtx --require dlss --require dlss-rr-dlaa --require dlss-combined \
  --require dlss-hud --require dlss-dynamic --require dlss-adaptive --require reflex-boost -o GPU-check
"$T" qualify report GPU-check/record.json -o GPU.html
```

`--dlss-suite` 请求 20 个配置。`--require dlss-hud` 使用序章字幕，核对三帧界面指令、数据上传、R8 透明度、独立背景、光线重建与两倍帧生成。单项可用 `--require dlss-fg3` 等参数，设备和基础超分同时检查。固定输入配置核对三帧求值、一次历史重置、驱动协商尺寸和最终 PNG。组合配置还核对光线重建、两倍帧生成、呈现顺序和低延迟标记。自适应配置记录设备上限、240 Hz 测试目标和三帧实际倍率。动态输入三项 `dlss-dynamic`、`dlss-dynamic-rr`、`dlss-dynamic-fg` 将目标设为 1000，主动制造压力。检查 14 帧内尺寸确实降低、没有越界且历史连续，还会核对最后一项的帧生成数量与呈现顺序。缺少图形桌面或相应驱动时保留待验。未覆盖必测项返回 77，检查失败返回 1。

窗口配置通过后，`--evidence` 还会保存同名的原始追踪文件。完整引擎和导出播放器都会校验真实帧与生成帧的提交顺序。导出帧证据或进行图像对比时会重新核对原始追踪摘要与呈现统计。早期记录未包含这些统计。

```sh
"$T" frames GPU-check/dlss-fg3.json --metric queueGap -o FG-timing.html
```

在[帧分析](debugging.md#检查真实帧和生成帧的显示节奏)中核对生成帧的实际提交次数、最长间隔和驱动返回的显示时间。硬件矩阵的 P95 按相邻图像计算。几帧的资格检查只验证数据链路，做性能决策前需另录足够长的运行记录。

需要回看帧生成结果时，给引擎验收命令加 `--frame-evidence`，并指定 `--evidence` 和至少一个帧生成配置。下面以三倍帧生成为例。

```sh
"$T" qualify run --require dlss-fg3 --frame-evidence --evidence -o FG3
"$T" qualify frames FG3 --channel dlss-fg3 -o Gallery-frames.zip
```

第一条命令先测正常呈现，再单独渲染一次。第二次使用原配置，核对驱动日志、插帧顺序、实渲末帧和图像尺寸。自适应倍率及动态输入可能和第一次不同。序列只保留第二次的数据，耗时留空。正常呈现的计时仍在主记录里。每种配置最多保留八张 1920 × 1080 图片。

第二条命令会对照 `record.json` 复核主截图、ZIP 和每张图片的 SHA-256。指定输出必须是新文件。将导出的 ZIP 拖入「打开帧序列」。完整套件可以配合 `--dlss-suite`，但每个可用的帧生成配置都会额外渲染一次。没有采到任何插帧、或必选项缺少所需硬件时返回 77。帧号、校验值或图片不一致时返回 1。

需要按插帧时刻生成[实渲基准](frame-comparison.md#为插帧验收生成实渲基准)时，保留同一套引擎和资源，运行 `tenon qualify reference FG3 --channel dlss-fg3 --backend cpu -o Gallery-base.zip`。把它和 `Gallery-frames.zip` 一起导入帧序列查看器，或用 `tenon qualify score` 导出指标。

运行 `tenon frames Gallery.json --metric nvInput -o latency.html`，打开[离线报告](debugging.md#查看完整版的-gpu-瓶颈)，可逐帧检查重建、帧生成和输入采样时间。

`TENON_NGX_TRACE=1` 输出逐帧日志。`--trace` 文件中的 `nvTiming` 根据驱动返回的呈现 ID 汇报，可能延后数帧或出现于文件末尾。所有 `Us` 字段都用微秒。`simUs` 是模拟，`submitUs` 是渲染提交区间，`gpuUs` 是 GPU 执行区间，`inputToGpuUs` 从采样到 GPU 结束。区间可重叠，不能相加。显示扫描与面板响应需要外部测量。驱动未返回有效数据时不填零。`reflex` 核对标记，`reflex-boost` 还要求至少一份完整的驱动报告。

版本 3 及以上的 [VK_NV_low_latency2](https://docs.vulkan.org/refpages/latest/refpages/source/VK_NV_low_latency2.html) 支持[显式关联提交和呈现](https://docs.vulkan.org/refpages/latest/refpages/source/VkLatencySubmissionPresentIdNV.html)，较早版本使用隐式关联。详见[驱动计时接口](https://docs.vulkan.org/refpages/latest/refpages/source/vkGetLatencyTimingsNV.html)。

自动验收不能判定运动拖影、遮挡、透明物、界面变形和镜头切换质量。发布时还需要目标显卡上逐项查看并记录驱动、运行库版本、持续帧率、显存和延迟。
