# 先保存光照，再做后期

在 Linux 完整版用 `--save-film` 保存最后一帧。可以反复比较降噪、运动模糊、色调和曝光，不必重新追踪光线。导出的原片可以交给支持多通道 OpenEXR 的合成工具。

```sh
tenon render --scene gallery --quality photo --width 1280 --height 720 \
  --spp 32 --bounces 6 --save-film shots/gallery.exr -o shots/original.png
tenon film shots/gallery.exr --info
tenon film shots/gallery.exr --denoiser off --neutral -o shots/light.pfm
tenon film shots/gallery.exr --denoiser atrous --tone filmic --exposure 0.35 \
  --vignette 0.15 --temperature -0.2 --bloom 0.08 -o shots/cool.png
tenon film shots/gallery.exr --aov-dir shots/passes --aov-format pfm -o shots/again.png
```

`tenon play` 和完整 Linux 游戏也接受 `--save-film`。离线模式可以配合回放和 `--frames`。交互窗口需要先指定结束帧，限时演示和回放可用自己的结束时间。多帧录制只保存最后一张原片。原片文件名必须以 `.exr` 结尾，且目标路径必须空闲。导出先写同一目录中的临时文件，完成后通过硬链接创建目标文件。请使用支持硬链接的文件系统。

## CPU 并行追踪

完整 Linux 包的 `render`、`play` 和游戏可用 `--threads 0..64`。默认的 0 按进程可用 CPU 数分配，最多 32 个，少于 8192 条首发路径时直接串行。1 固定为串行，2 至 64 为包含主线程的上限。画面过小、系统限制线程创建或未编译并行内核时，实际数量会更少。加 `--profile` 查看最后一帧 CPU 积分使用的线程数。

每个工作线程运行同一个 Bid 积分器，独立持有栈、分配区、命中数据与环境采样结果，复用只读的 Embree 场景与纹理。每个像素的采样次序不变。所有像素写完后才输出整张原片并进行降噪。可用 `--threads 1` 和相同种子复核并行结果。选项限定 CPU 路径积分和 Bid 单采样实时预览。前者按像素块分工，后者按扫描线分工，合并后再顺序叠加局部烟雾。启用原生预览时，能使用原生内核的镜头会在分析输出中标记为 `CPU live | native`。原生预览、降噪和 Embree 建树有独立的调度。网页的设置见 [Web Workers](web-workers.md)。

编译时 CMake 优先使用与 Bid 编译器配套的 `libbidrt.a`，自动开启 `TENON_BID_WORKERS`。只有单文件编译器时，默认保留串行实现。

## 原片和成片的区别

捕获点在路径积分之后、第一遍降噪之前。分辨率等于光线采样时的内部宽高。`--supersample 2` 时宽和高各为成片的两倍，开启缩放时则记录缩放后的像素。需要逐像素比较时，请使用相同的内部分辨率。

- 原片包含采样出的镜头景深和直接、间接光。支持路径光照。探针重照明在捕获点之后执行，因此 `--gi probes` 和 `--gi radiance` 与原片导出互斥。
- 原片不含后续的水面合成、天气、大气、预览镜头模糊、时间历史、升频、UI、调试叠层、字幕和视频编码。重放不会重新运行这些步骤。实时预览的简化光照和辅助通道仍遵循[原渲染路径](rendering.md#写实摄影)。
- `tenon film` 无须场景、脚本或 GPU。默认按保存时的选项在 CPU 上执行降噪、快门、场景调色和显示处理。Vulkan 空间降噪的重放采用 Bid 实现，浮点舍入可能不同。若原片包含多帧运动，使用 `--shutter 0` 可以查看冻结画面。
- `--neutral` 重置快门、场景调色和显示效果，保留所选降噪器。配合 `--denoiser off` 和 PFM 可得到原始线性颜色。`--grade-ev` 调整线性曝光，作用于 PFM 和 PNG，范围为 −12 到 12。`--exposure` 调整显示曝光，只影响 PNG，范围为 −30 到 30。
- 可以覆盖 `--contrast`、`--saturation`、`--temperature`、`--vignette`、`--bloom`、`--tone`、`--aa off|fxaa`、`--filter` 和 `--filter-strength`。输入参数的完整列表见 `tenon film --help`。

## 离线检查页

```sh
tenon film shots/gallery.exr --review --label 画廊 --pixels -o gallery.html
tenon film A.exr --review --label 晨光 --reference A-512.exr --previous A-old.png \
  --add B.exr --label 黄昏 --reference B-512.exr -o lighting.html
```

在完整 SDK 下运行，打包需要 Python 3。用浏览器打开 HTML 即可拖动分隔线，也能从 A、B 菜单切换降噪前后、参考图、旧版、深度、法线、反照率、运动、粗糙度、编号和反射距离。双画面同步放大和拖动。点击图像选点，键盘方向键可移动像素。分隔线获得焦点时用左右键调整比例，X 交换两侧，F 全屏，0 复位。

- 用 `--add` 开始下一张原片。`--label`、`--reference` 和 `--previous` 分别属于它们前面的原片。可选旧版图应为同尺寸的非隔行 RGB8 PNG。建议从旧版 `tenon film` 导出，避免 UI 和额外屏幕效果影响对照。
- 参考文件应为同机位、同帧、同分辨率、高采样的原片。统一采用当前原片的场景调色和显示曝光，关闭快门和屏幕滤镜。显示的百分比等于降噪后误差除以原始误差再减 1。两次误差都用调色前的线性 RGB 与未降噪参考片求平均绝对差。切换 A、B 菜单只改变目视对照。外部 PNG 不参与误差统计。
- 检测到深度或对象编号不一致时提示错位像素数，隐藏百分比。相对误差图只在多采样时出现，计算式为亮度均值方差的平方根除以亮度加 0.012 的和。图表柱高按像素数的平方根缩放。
- 默认嵌入预览、辅助图和统计。`--pixels` 会把每张被检查原片的全部 17 个浮点通道写入报告，分享前请确认这些数据可以公开。支持 DecompressionStream 的浏览器按 16 行分块解压选点数据。报告不联网，单个文件上限 256 MiB，超过时可拆分镜头或省略 `--pixels`。
- 报告创建时保留原文件，输出路径需空闲。若源文件在读写，等引擎完成原片导出后再打包。

## 截图回归检查

已有成片时，直接检查两张 PNG。可以把多组画面对照和可选的逐像素原始通道一起存入离线页。不同组可以有不同的分辨率。以下命令比较两组画面，并把判定结果写入标准输出。

```sh
tenon film new/hall.png --review --reference base/hall.png --label 前厅 \
    --add new/ridge.png --reference base/ridge.png --label 山脊 \
    --pixels --tolerance 2 --max-changed 16 --json -o changes.html > changes.json
```

- 每组需要同尺寸的非隔行 RGB8 或 RGBA8 PNG。每轴最多 8192 像素，每张最多 16,777,216 像素。输入去掉文本和色彩配置等附加块，透明像素也比较全部通道。单个文件和整个 HTML 分别以 256 MiB 为限。请将 PNG 和 EXR 对照分开生成。
- 对每个像素取 R、G、B、A 原始字节绝对差的最大值。RGB 的 A 为 255。只有严格大于 `--tolerance` 的像素计入超差数，默认容差为 0。每组独立判断，任何一组超过 `--max-changed` 就返回 1，仍保存报告。省略上限只作对照。成功返回 0，输入或打包错误返回 2。请为每次运行指定新的 HTML 路径。
- `--json` 输出 `schema=1`、数组 `captures` 和整份报告的 `failed`。每组的 `equal` 是完全相同数，`changed` 是超差数。`mean` 为全图平均差值，`maximum` 为最大差值，`peak` 为按行扫描时的首个最大差异坐标，完全相同为 `null`。`box` 是超差区域的左、上、右、下坐标，右下不包含在内，无超差为 `null`。坐标从左上角的零开始。未设上限时 `passed` 为 `null`。
- 报告中拖动容差条可试算结果，点击“定位最大差值”会放大并选中该像素。检查逐像素数值需在生成时传入 `--pixels`。试算不会修改 JSON 或原始检查标准。

复测前固定游戏版本、资产、采样种子、输入回放、帧号、画面尺寸、`--rays`、`--aa`、`--fx`、天气、HUD 和滤镜。请先在目标设备上重复采集确定浮点波动范围。测试环境不同或光追档位变化时，即使几何一致，阴影和间接光也可能变化。

## 数据布局

导出采用 [OpenEXR 文件规范](https://openexr.com/en/latest/OpenEXRFileLayout.html)中的单部件、未压缩扫描线，每个通道为 32 位浮点数。第 0 行在上侧，扫描线按 Y 递增。每像素 68 字节，1920 × 1080 约 134.5 MiB。Tenon 重放仅接收引擎生成且布局未变的原片。若合成软件改变了通道、压缩方式、标签或布局，请保留原文件用于重放。

| 通道 | 含义 |
| --- | --- |
| `R G B` | 线性辐射亮度，按相机路径求平均 |
| `Z previousZ` | 当前和上一帧视线方向的深度。无有效命中时可为零 |
| `albedo.R/G/B`、`normal.X/Y/Z` | 反照率和世界空间表面法线 |
| `motion.X/Y` | 从当前像素到上一帧的偏移，单位为内部像素 |
| `id roughness specularDistance` | 对象标识、粗糙度和镜面反射距离 |
| `variance` | 按线性亮度估算的样本均值方差。只有一个样本时写入零 |

对每个像素的 N 条路径，在线累计亮度偏差平方和 M2。N 大于 1 时保存 M2 / (N × (N − 1))。滤波阶段将相对标准误差暂存在每像素一个字节中，不会更改原片中的浮点方差。低差异采样和分层采样之间存在相关性，该数值适合用作滤波参考，无法替代独立重复渲染的统计误差。

`--info` 打印 JSON。`spp` 乘以 `strata` 的平方得到每像素实际路径数。`denoiser` 的 0、1、2 分别代表关闭、空间滤波和 à-trous 降噪。`tone` 的 0 到 3 对应 linear、aces、reinhard、filmic。`filter` 的 0 到 7 对应 off、convex、vignette、mono、cinema、warm、cool、sepia。
