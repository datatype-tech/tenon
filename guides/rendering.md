# 渲染与捕获

在源码根目录执行下列命令。安装包用户将 `./build/bin/` 换为 `./bin/`，将相对路径 `samples/` 换为 `share/tenon/samples/`。不指定子命令时使用 `render`。默认无头渲染 `studio`，输出 `640 × 360` 的 `tenon.png`，无需 X11、Wayland 或音频设备。

本页参数用于完整 Linux 渲染器。轻量播放器的 `--renderer`、`--fx` 与 WebGPU 配置见[跨平台发布](portable.md)。选择[层次细节](detail.md)、[水体与天气](water-weather.md)或[过场时间线](cinematics.md)时，可沿用下列分辨率与捕获参数。

## 先选后端

```sh
./build/bin/tenon --list-devices
./build/bin/tenon verify --backend cpu
./build/bin/tenon --backend cpu --scene gallery --width 320 --height 180 \
  --exposure -0.45 --spp 2 --aov-dir build/passes --aov-format png -o build/gallery.png
```

| `--backend` | 行为 |
| --- | --- |
| `auto` | 依次尝试硬件 KHR 光追、硬件 Vulkan Compute 和 Bid + Embree 4 纯 CPU。每种硬件路径优先独显，其次集显 |
| `nvidia`、`amd` | 按 PCI 厂商编号筛选，再按 KHR、Compute 顺序尝试。未匹配时返回 77 |
| `vulkan` | 强制 Vulkan KHR 光追管线。要求 Vulkan 1.2、缓冲区设备地址、加速结构、延迟主机操作和光追管线 |
| `compute` | 强制 Vulkan 1.2 计算管线。Bid 构建三角形包围盒层次结构，计算着色器遍历。要求计算队列和至少六个存储缓冲区绑定 |
| `cpu` | 直接调用 Embree 求交，Bid 负责采样、着色、反弹、体积与滤波。无需 Vulkan 驱动，另有完全不链接 Vulkan 的构建 |

显式选择 `vulkan` 和 `compute` 时允许软件 ICD。加 `--require-gpu` 只接受物理独显或集显。`--vendor amd` 或 `--vendor nvidia` 限定厂商，`--device N` 按当前枚举序号选卡。`--backend cpu` 与这三个筛选条件互斥。Vulkan 在离屏缓冲区中分块工作，窗口显示同一张图，无需 Vulkan 交换链。

```sh
./build/bin/tenon --backend nvidia --width 160 --height 90 --spp 1 -o build/nvidia.png
./build/bin/tenon --backend compute --vendor amd --width 160 --height 90 --spp 1 -o build/amd.png
./build/bin/tenon --backend vulkan --require-gpu --device 0 --width 160 --height 90 -o build/khr.png
./build/bin/tenon verify --backend nvidia
./build/bin/tenon verify --backend amd
./build/bin/tenon verify --backend compute --device 0 --require-gpu
```

`verify` 直接检查已打开的上下文，报告后端、PCI 厂商及设备编号，标明物理 GPU 或软件。程序对目标与 CPU 分别追踪三帧移动相机，在 72 × 42 内部尺寸上比较深度、运动向量与实体 ID，再比较时域重建至 96 × 56 后的线性 RGB。它不写入文件。通过代表此场景和后端通过一致性测试，性能需在实际游戏和目标分辨率下测量。

退出码 `0` 表示成功，`1` 表示初始化、提交、捕获或写入失败，`2` 表示选项或资源错误，`77` 表示所需后端或提供器不可用。若要验证实卡，检查日志中的设备名、API 和所选路径。llvmpipe 只能验证软件执行。

## 分辨率与内存预算

```sh
./build/bin/tenon --resolution 4k --upscaler spatial --render-scale 0.5 --plan
./build/bin/tenon --resolution 8k --history 0.6 --frames 2 --plan
```

`--plan` 只估算主机上的图像缓冲区和采样数，不打开设备、加载场景或写图。还需为场景、显存、显示和导出保留空间。高分辨率先看预算。`--resolution` 与手动宽高互斥，单边最大 8192，像素总数最多 33,177,600。

| 预设 | 尺寸 | 预设 | 尺寸 |
| --- | --- | --- | --- |
| 1k | 1024 × 576 | 720p | 1280 × 720 |
| 1080p | 1920 × 1080 | dci2k | 2048 × 1080 |
| 2k / 1440p | 2560 × 1440 | 3k | 3072 × 1728 |
| 4k / 2160p | 3840 × 2160 | dci4k | 4096 × 2160 |
| 5k | 5120 × 2880 | 6k | 6144 × 3456 |
| 8k / 4320p | 7680 × 4320 | | |

## 连续帧与恢复

```sh
./build/bin/tenon --scene gallery --backend cpu --fps 24 --frames 12 --spin Joinery 2.5 \
  --width 224 --height 126 --sampling stable --ssaa 2 --spp 1 --bounces 4 \
  --history 0.58 --exposure -0.45 --sequence build/frames -o build/last.png
```

`--spin BLOCK D` 每帧绕实体局部 Y 轴旋转 D 度，子树随动。`--orbit D` 围绕目标绕世界 Y 轴转动相机。两者范围均为 -360 到 360 度。终端里用单引号包住带 `$` 的实体路径。`--fps` 控制片段采样时间，外部编码器应使用相同帧率。`render` 的第一帧时间为 `--time`，默认 0。

`--sequence DIR` 导出与主输出同格式的 `frame_000000.png` 等编号帧。`--frames N` 为结束编号，不包含第 N 帧。`--from-frame K` 仅用于无头序列，保留原编号和时间。历史混合和时域超分需要先渲染一段重叠帧来预热，恢复后丢弃这段重叠部分。游戏会先补算模拟和声音。`--output` 和 `--aov-dir` 只写最后一帧。目录按需创建，已有普通图像文件会被替换，不会自动清空旧序列。

## 画质与镜头

| 参数 | 渲染默认值 | 用途 |
| --- | --- | --- |
| `--spp`、`--ssaa` | 4、1 | 每像素共 spp × ssaa² 个样本，总数最多 4096。ssaa 为每边 1 到 4 格 |
| `--bounces` | 3 | 反弹上限 0 到 12，0 仍计算直接光和自发光 |
| `--quality` | auto | trace 使用完整渲染路径，live 请求低采样预览，photo 适合高质量截图和离线成片 |
| `--gi` | path | probes 为表面探针，radiance 为世界空间两级光照缓存。两种探针模式都要求反弹次数为零或省略 `--bounces` |
| `--sampling`、`--seed` | stable、42 | stable 固定每个像素的随机序列，减少背景闪烁。progressive 每帧变换种子，适合累积采样 |
| `--denoise` / `--no-denoise` | 开 | 用深度、法线、反照率和 ID 引导的空间滤波 |
| `--denoiser` | spatial | 可选 atrous 多尺度滤波、spatial 单轮滤波或 off。photo 默认 atrous |
| `--anisotropy` | 1 | 各向异性贴图过滤。可选 1、2、4、8、16，1 表示普通 mip 采样 |
| `--history` | 0 | 历史颜色权重 0 到 1。时域超分采用专用历史权重，见[超分接口](upscaling.md) |
| `--fov` / `--ortho` | 场景相机 | 透视垂直视场角或正交垂直跨度，两者互斥 |
| `--shutter` | 0 | 运动模糊的快门角度，范围 0 到 360 度。0 关闭，180 表示半帧曝光 |
| `--aperture`、`--focus` | 场景相机 | 光圈半径和沿视线的焦平面距离。半径 0 关闭景深 |
| `--exposure`、`--tone` | 0、aces | 曝光补偿 -30 到 30 EV 和 aces、filmic、reinhard、linear 显示变换 |

静止背景像有颗粒在跳动时，优先用 `stable`。远处纹理闪烁时检查 UV、mip 层级和采样数。用无损 PNG 判断渲染效果，再检查视频编码。高压缩视频仍可能带来块状噪声。景深造成的虚化可用 `--aperture 0` 对比。

### 写实摄影

需要复查曝光、降噪或快门时，用 [多通道原片](film.md)保存积分输出。运行 `tenon film FILE.exr -o OUT.png` 可在没有原场景的机器上重新出图。

以下命令用于 Linux 完整版。浏览器或桌面轻量播放器可直接按 F8 使用[光追摄影模式](photography.md)。

```sh
./build/bin/tenon render --scene gallery --quality photo -o build/print.png
./build/bin/tenon render --scene gallery --quality photo --resolution 1080p \
  --spp 64 --backend cpu --aov-dir build/plates -o build/print.pfm
```

比较 CPU 和两条 Vulkan 路径的像素时，建议固定场景、输入回放、帧号、`--quality trace`、`--spp` 和 `--bounces`。CPU 的 `live` 档在单样本、零反弹等条件下会走[简化预览光照](../engine/render/cpu/realtime.bid)，阴影和高光可与完整积分结果不同。

CPU 单采样实时预览为每盏有效光源发射遮挡射线，半透明挡板按透过率逐层衰减。高光与离线渲染共享 GGX 分布、相关遮蔽项和折射率计算。单光线预览把直接高光粗糙度下限设为 0.24，按光源张角展宽，矩形灯按等面积圆盘估算。照明方向及阴影取光源中心。需要真实面积采样与柔和半影时用多样本完整光追。探针负责漫反射时，关闭缺省环境补光。[实测用例](../tests/cli/preview_light.py)核对法向反射率、光源尺寸与第二盏灯的阴影。

实时预览在单样本透视和正交镜头下可用多线程 Embree 逐行追踪玻璃，保留有色阴影、实际光程吸收、面光源采样与全内反射。有透明混合层、局部体积、传统程序图案或额外采样时，完整版 CPU 使用 Bid 积分器。[对比测试](../tests/cli/glass.py)使用相同的光照、镜头和随机序列核对两个实现。

在 `--quality live` 或游戏的自动预设中，未指定反弹次数且使用默认路径光照时，CPU、Vulkan Compute 和 Vulkan 光追管线可以沿光滑玻璃继续追踪最多 8 个界面。折射路径遇到非透射材质时停止，穿透权重小于 0.1% 也会停止。该分支使用[与轻量版相同的界面约定](live-rays.md#折射玻璃)。设置 `--bounces 0` 会关闭自动穿透。手动指定正值时，玻璃的进、出各占一次反弹。探针仍遵守零反弹约束。

同一预设还为光滑不透明表面发射一次场景反射射线。它能看见镜头背后的物件、遮挡和发光面，遇到玻璃时可继续透射。反射贡献已经扣除对应比例的预过滤环境光，避免重复照亮。首个表面的深度、法线和运动矢量不受镜像影响。

粗糙度从 0.10 到 0.345 时平滑减弱反射权重。粗糙度达到 0.345，反射方向落入表面或单通道最大权重小于 1% 时省去这条射线。实时预设使用单个方向近似高光反射，粗糙倒影、镜中镜与间接漫反射请用 `--quality photo`。指定 `--bounces 0` 可明确关闭额外路径，仍保留直接光及环境贴图。[镜面测试](../tests/cli/mirror.py)核对离屏卡片亮度、遮挡、玻璃和主表面深度。

`--quality photo` 在完整播放器和渲染器中启用 16 次采样、4 次反弹、`atrous` 降噪和 `filmic` 色调映射。渲染分辨率默认 960 × 540，游戏默认 640 × 360。显式指定采样数、反弹次数、滤波、尺寸和显示变换时，参数顺序不影响结果。高采样会延长每帧耗时。交互调试可用 `--quality live`，再用同一份回放渲染高质量视频。

像素内采用带随机旋转的低差异序列，光圈按面积分层取样。对有粗糙度的不透光表面，漫反射、可见 GGX 微表面和 HDR 天空方向按混合概率估计同一束光的贡献。镜面与透射保留专门的路径。

`atrous` 在 CPU 上处理整幅线性画面，包括 Vulkan 回读的分块图像。两条及以上路径会同时估计[亮度均值的方差](film.md#数据布局)。同一表面上，稳定的针尖高光能保持亮度，单条路径偶发的亮点会参考邻域亮度限幅。再按深度、法线、对象 ID 和相邻像素各自的相对误差，在 1、2、4 像素间隔上逐轮滤波，最后恢复反照率纹理。光滑表面的细窄反射会获得更强的边缘保护。单样本模式仍按邻域分位数和亮度差滤波。镜头散焦时，依据光圈、焦距和前向深度计算弥散圆半径，逐步减弱焦外的材质边界约束。焦内轮廓会保留更多原始采样，减少窄亮条被暗面吞掉的情况。极细高光、透明边缘和焦外轮廓可能变软。评估材质时可加 `--no-denoise` 对照。深度、ID 等七个辅助通道保持中心射线的原值。

`--tone filmic` 按亮度压缩高光，在接近显示上限时逐渐降低色度。曝光和色调映射影响屏幕、PNG 和视频。PFM 保留滤波后的线性颜色。如需线性原始采样值，请同时关闭降噪、后期和历史混合。

## 间接光探针

需要将同一份静态光照带到网页、Windows 和 Linux 时，可以用 [`tenon bake`](irradiance.md) 将多方向漫反射和遮挡距离写到 `.tgi`。零反弹预览可以读取该文件。下面的实时探针会接管间接光，多次反弹路径追踪则直接计算光照。

```sh
./build/bin/tenon --backend cpu --scene gallery --width 288 --height 162 \
  --ssaa 2 --spp 1 --bounces 0 -o build/direct.png
./build/bin/tenon --backend cpu --scene gallery --width 288 --height 162 \
  --ssaa 2 --spp 1 --gi probes -o build/probes.png
```

第二条指令在主视图上布置稀疏探针，向完整场景发射半球射线，能接收到相机后方物体的反射光。法线或表面距离不一致的位置会单独补采样。低粗糙度表面另发反射射线。深度、对象 ID 等辅助通道保持原值。此模式只近似一次间接光，复杂透射和多次反射可用默认的 `--gi path`。

三种主视图后端都可配合探针。探针用 Embree 4 在 CPU 上查询可见性，包含 Vulkan 主视图。默认由 [Bid](../engine/render/gi/grid.bid) 采样和合成。可选的 `-DTENON_NATIVE_PREVIEW=ON` 会启用相同算法的原生版本，安装 TBB 开发包后支持并行处理。用 `--quality live` 时探针间距为 8 像素，每个探针采 10 条射线，其余模式为 6 像素和 28 条射线。

## 辅助通道

PFM 保存小端 float32，文件从底行开始。PNG 是 8 位显示图。`--aov-dir` 默认输出 PFM，可指定 `--aov-format png`。主颜色按输出尺寸写入，辅助通道保留内部渲染尺寸。

| 索引 | 通道 | PFM 含义 |
| --- | --- | --- |
| 0 | `-o` 指定 | 线性 RGB 含过滤和重建结果，不含界面 |
| 1 | depth | 沿相机前向的深度，未命中为 0 |
| 2 | motion | 当前到上一帧的像素位移，R 向右、G 向下，B 为 0 |
| 3 | normal | 世界空间法线 XYZ |
| 4 | albedo | 线性 RGB 反照率 |
| 5 | roughness | 粗糙度 |
| 6 | specular_distance | 镜面反射线的命中距离，未命中为 0 |
| 7 | id | 当前对象编号，背景为 0，见 `engine.render.mesh.object_id` |

辅助通道使用像素中心射线，不受采样抖动和光圈影响。PNG 的深度与距离做反向映射，法线与运动向量平移到可见范围，ID 用伪彩色。`native.render.sample` 以左上角为原点，越界返回 NaN。

## 窗口预览

```sh
./build/bin/tenon --window --backend cpu --width 320 --height 180 --spp 1 -o build/view.png
```

A/D、左右方向键或鼠标左键拖动控制环绕，W/S、上下方向键或滚轮控制缩放。也可使用手柄左摇杆。Esc、手柄东侧按钮或关闭窗口可退出。窗口默认持续运行，指定 `--frames` 可限制帧数。游戏的按键见[烬渡](game.md)。

## 预览拉焦

```sh
./build/bin/tenon render --scene wind --clip Salute --quality live --time 1.7 \
  --aperture 0.019 --focus 5.8 --profile -o build/focus.png
```

透视相机在实时档、单样本、无超采样、无时域历史时，先渲染清晰画面和水深，在天气之后、色调映射和 UI 之前对 HDR 图像做景深。算法利用前后景弥散圆的正负决定权重，最多对圆盘取 20 个采样，最大半径取 14 像素和图像高度 2.2% 中的较小值。`--profile` 的 `lens` 单列这一段的开销。屏幕外和前景背后的遮挡信息有限，穿透玻璃、发丝和大光圈散景的成片可改用 `--quality trace --spp 64`，在镜头上实际采样。

## 运动模糊和快门

```sh
./build/bin/tenon play --game meridian --headless --demo --quality live --backend cpu \
  --fps 30 --frames 61 --shutter 180 --no-hud -o build/moving.png
```

完整 Linux 渲染器在景深之后、调色与界面合成之前处理线性 HDR 画面。30 fps 下，180 度快门对应 1/60 秒曝光。原生预览、Bid 预览与光追都计算上一帧摄像机和物体姿态。变形网格使用当前命中点的重心坐标定位到上一帧的三角形。

算法沿运动向量的正负方向按曝光长度积分，检查深度和对象边界。以 16 × 16 像素分块搜索快速前景，采样的物体必须能在曝光期间扫过当前像素，避免把移动背景的颜色拖到静止的前景上。首帧、历史失效或切镜时跳过，续渲和单独导出游戏末帧时会补算必要的上一帧。辅助通道和 UI 保持清晰，性能记录计入 `lens` 阶段。

这是屏幕空间近似。半径上限为内部图像的 16 像素。透明物体使用最前方命中的运动，屏幕外和完全被挡住的表面无法复原。反射、高光、天空和粒子不一定有独立的运动向量。录制中有镜头瞬移时，需重置历史或关闭快门效果。程序接口为 `capture.shutter`，单位同命令行。

## 用世界空间缓存计算漫反射

```sh
./build/bin/tenon render --scene gallery --backend cpu --quality live --gi radiance \
  --width 768 --height 432 --frames 3 --fps 24 --profile -o build/room.png
```

`radiance` 在相机焦点周围维护两套 9 × 7 × 9 的规则网格。细网格间距按对焦距离量化为二的幂，粗网格间距为其四倍。首次绘制计算 1,134 个探针的六个方向。每个探针首段发射 32 条射线，非实时档为 96 条。射线接触漫反射表面后按余弦分布再采一个方向，让相机背后的颜色也能经反射墙传回画面。查询场景使用完整 Linux 运行时的 Embree。直接照明仍可选择 CPU、Vulkan KHR 或 Compute。

合成时在相邻探针间按位置、法线和方向插值，并向候选探针测试遮挡。局部缺少有效探针或超出空间范围时退回即时半球采样。低粗糙度表面另追踪反射。屏幕深度、法线、运动和对象 ID 均保留。对镜面间的重复反射、复杂的玻璃或多层透明介质，可另选 `--gi path` 并提高反弹次数。

`--profile` 中的 `GI cells`、`reused`、`updated` 和 `transport rays` 分别是末帧的总探针数、复用数、更新数和填充探针的首段射线数。该计数不含可见性、反射、补采和第二段射线。移动相机按整层替换进入范围的探针，镜头不动且场景不变时不会重算网格。几何、材质、光源、天空、采样预算改变时会重算，频繁变形的场景应同时比较 `--gi probes` 和 `--gi path --bounces 0` 的成本。

`--gi radiance --gi-budget 189` 将普通几何运动引起的旧探针更新分摊到多帧。允许 0 到 1134，默认 0 立即更新。稳定视野内，189 的预算可以在运动停止后的最多六帧内清空队列。角色移动时的间接光可能略有滞后，遮挡查询仍使用当前几何。光源、天空、材质表、三角形数量改变、切镜或网格尺度变化时会强制刷新。刚进入网格的区域也立即计算。`pending` 是尚待处理的旧探针数，`new` 是本帧必须计算的探针数，后者不占预算。因此这项参数不能限定整帧耗时。

## 整帧超采样

`--supersample 2` 将每个方向的内部分辨率加倍，完成水面、云雾、景深和调色后，在场景线性空间取 2 × 2 均值，再绘制最终尺寸的字幕和 UI。还可选 3 或 4，开销分别约为原像素数的 9 倍和 16 倍。`--ssaa` 控制主射线采样网格，水体等后续通道仍使用内部分辨率。

生成 1920 × 1080 的静帧时，`--supersample 2` 会用 3840 × 2160 的内部画面。辅助通道也保留该尺寸。内部画面每边最多 8192 像素，总像素数不超过 33177600。可以先加 `--plan` 估算显存以外的基础缓冲区。倍率大于 1 时需要关闭放大算法并保持 `--render-scale 1`。

## HDR 环境照明

使用等距柱状投影的 Radiance `.hdr` 文件，宽高比 2∶1，最大 4096×2048。先用小全景验证构图。全景图、材质图和各自的缩小层共用一个图集，完整版还要为全景的亮度分布表留出空间。命令行参数适用于 Linux 完整版场景和游戏。

```sh
./build/bin/tenon render --scene studio --environment assets/studio.hdr \
    --env-yaw 35 --env-exposure -1 --spp 32 --bounces 4 -o build/lighting.png
```

用 Bid 的 `scene.environment(path,yaw,exposure)` 为场景加载环境光，检查布尔返回值，退出时调用 `scene.release()`。也可将全景放进项目的 `assets`，用相对于关卡文件的路径。TML 示例为

```tnm
entity Sky {
    type = sky;
    environment = "garden.hdr";
    yaw = 35;
    exposure = -1;
}
```

图像中心朝向世界 -Z，顶行为 +Y。正偏航使全景中心转向 +X，曝光 +1 EV 将环境辐亮度加倍，场景中原有的光源不受影响。程序天气可能替换背景，查看原始全景请用 `--weather off`。

- CPU、Vulkan KHR 和 Vulkan Compute 使用同一线性 RGBE 图集。反弹路径在余弦半球和按亮度、立体角构建的全景分布间采样，同时检查实际几何遮挡。镜面路径仍依材质的 GGX 分布采样。
- 零反弹和轻量播放器用三阶共九项球谐系数近似漫反射，用随粗糙度变化的缩小层近似反射。探针模式的漫反射由探针求解。网页、Windows 和 Linux 轻量版通过场景加载环境贴图，采用实时近似。
