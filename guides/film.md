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

## 原片和成片的区别

捕获点在路径积分之后、第一遍降噪之前。分辨率等于光线采样时的内部宽高。`--supersample 2` 时宽和高各为成片的两倍，开启缩放时则记录缩放后的像素。需要逐像素比较时，请使用相同的内部分辨率。

- 原片包含采样出的镜头景深和直接、间接光。支持路径光照。探针重照明在捕获点之后执行，因此 `--gi probes` 和 `--gi radiance` 与原片导出互斥。
- 原片不含后续的水面合成、天气、大气、预览镜头模糊、时间历史、升频、UI、调试叠层、字幕和视频编码。重放不会重新运行这些步骤。实时预览的简化光照和辅助通道仍遵循[原渲染路径](rendering.md#写实摄影)。
- `tenon film` 无须场景、脚本或 GPU。默认按保存时的选项在 CPU 上执行降噪、快门、场景调色和显示处理。Vulkan 空间降噪的重放采用 Bid 实现，浮点舍入可能不同。若原片包含多帧运动，使用 `--shutter 0` 可以查看冻结画面。
- `--neutral` 重置快门、场景调色和显示效果，保留所选降噪器。配合 `--denoiser off` 和 PFM 可得到原始线性颜色。`--grade-ev` 调整线性曝光，作用于 PFM 和 PNG，范围为 −12 到 12。`--exposure` 调整显示曝光，只影响 PNG，范围为 −30 到 30。
- 可以覆盖 `--contrast`、`--saturation`、`--temperature`、`--vignette`、`--bloom`、`--tone`、`--aa off|fxaa`、`--filter` 和 `--filter-strength`。输入参数的完整列表见 `tenon film --help`。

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
