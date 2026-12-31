# 分辨率重建与 DLSS 接口

主路径位于 `engine/render/upscale.bid`。输入为内部尺寸的线性 HDR 颜色和辅助通道。输出为目标尺寸的独立浮点颜色缓冲区。色调映射、文字和 HUD 都在重建之后绘制。厂商扩展可替换该阶段，游戏逻辑不用改。

## 选择模式

| 模式 | 适用情形 |
| --- | --- |
| `--upscaler off` | 默认选项，内部和输出尺寸相同 |
| `--upscaler spatial` | 单帧重建。根据亮度梯度沿边缘插值，不依赖前一帧 |
| `--upscaler temporal` | 时域抗锯齿或重建。使用八个亚像素偏移、上一帧的线性颜色、深度、法线、材质与运动向量 |
| `--upscaler dlss` | NVIDIA NGX 可选入口。默认包未附带 SDK、模型或厂商运行库，返回 77 |

`--render-scale` 是单边渲染比例，范围 0.25 到 1.0，内部尺寸四舍五入且至少为 1。比例 0.5 时像素数约为原来四分之一。全分辨率后处理、显示和场景计算仍有开销。空间与时域模式均使用 Bid，可以配合 CPU、Vulkan KHR 或 Vulkan Compute。

```sh
./build/bin/tenon --resolution 4k --render-scale 0.5 --upscaler temporal --frames 8 --plan
./build/bin/tenon --scene gallery --width 320 --height 180 --spp 1 --frames 8 \
  --render-scale 0.625 --upscaler temporal --exposure -0.45 -o build/temporal.png
./build/bin/tenon play --backend cpu --width 384 --height 216 \
  --render-scale 0.625 --upscaler spatial --quality live
```

时间重建的默认权重为 0.84。相机、物体与背景都静止时逐帧累积样本，显式传入 `--history` 可指定固定的基础权重。运动时先校验上一帧对应表面，再按当前帧局部亮度范围约束历史颜色，降低拖影。相机跳切调用 `native.render.reset_history(id)`。快速变化的半透明粒子、远处细线和反光仍可能产生闪烁或残影，需对比同一片段的无损帧。

## 给游戏设置画质默认值

在项目的 `main.bid` 中使用与普通启动器相同的游戏对象。原有 `launch` 和 `launch_filmic` 仍然可用。

```bid
var main() => {
    var image=import("tenon.engine.app.graphics").Graphics();
    image.filmic=true;
    image.allow_dlss=true;
    image.dlss=false;
    image.aa="fxaa";
    image.filter="vignette";
    image.strength=35;
    image.anisotropy=4;
    image.detail=0.75;
    return import("tenon.engine.app.player").launch_configured(import("game").Game(),"My game",image);
}
```

- `allow_dlss=false` 会禁止完整客户端的 `--dlss on` 和 `--upscaler dlss`。允许使用时，`dlss=true` 会在启动时请求 NGX。玩家可以用 `--dlss off` 关闭。开发者同时禁用和请求 DLSS 会导致配置校验失败。
- 完整 Linux 客户端可加载[独立 NGX 模块](dlss.md#使用安装好的-linux-客户端)或直接链接 SDK，需配套驱动和兼容硬件。[Windows 和 Linux Live](live-dlss.md) 通过可选外部模块运行 NGX，显式请求时若缺少模块或兼容设备，返回 77。Web 沿用项目抗锯齿，强制 DLSS 配合 `auto` 时退回 TAA。
- `aa` 默认 `auto`。可通过 `--aa off|fxaa|taa|ssaa2|ssaa4` 选择关闭、快速近似、时域或 2/4 次采样。完整客户端的 TAA 使用 `temporal` 重建，不能同时选择不同的重建器。超采样与已有采样预算共同决定总光线数。
- `anisotropy` 默认 1。游戏可选择 1、2、4、8 或 16 作为贴图采样上限。完整客户端、轻量客户端和网页都支持，对应 `--anisotropy 4` 和 `?anisotropy=4`。
- `filter` 支持 `off`、`convex`、`vignette`、`mono`、`cinema`、`warm`、`cool`、`sepia`。通过 `--filter convex --filter-strength 60` 可覆盖默认值，强度范围 0 到 100。滤镜和 FXAA 作用于显示图像，保留线性 PFM、辅助通道和清晰的 HUD。
- `detail` 对应 `--detail-px`，范围 0 到 64。详见[几何细节](detail.md)。
- 在网页、Windows 和 Linux Live 上，F4 和 F5 分别循环选择抗锯齿及滤镜。网页的画面菜单会按页面路径和游戏名保存选择。地址中的 `?aa=taa&filter=convex&filter-strength=60&rays=960` 优先于已保存的偏好。固定帧数的网页回归不会读写这些偏好。

### 跨平台项目文件

游戏启动器在解析玩家选项前读取 `assets/tenon.graphics.json`。三个启动器都支持。文件可以省略，只有 `version` 是必填字段。缺省项沿用 Bid 脚本的设置。每次修改后需重新打包嵌入资产的客户端。

```json
{
  "version": 1,
  "width": 1280,
  "rays": 0,
  "aa": "taa",
  "anisotropy": 4,
  "detail": 1.5,
  "filmic": true,
  "filter": "vignette",
  "strength": 35,
  "dlss": "prefer"
}
```

| 字段 | 可选值与作用 |
| --- | --- |
| `width` | `0` 保留引擎的自动选择，或 320 至 3840 的 16 倍数，输出为 16∶9。玩家显式指定尺寸优先 |
| `rays` | Web 和轻量桌面版的射线宽度。交互时 `0` 自适应，`-1` 原生，整数 96 至 3840 固定预算。实际采样不超过输出宽度，HUD 保留输出分辨率 |
| `aa` | `auto`、`off`、`fxaa`、`taa`、`ssaa2`、`ssaa4` |
| `anisotropy` | 1、2、4、8、16 |
| `detail` | 几何簇允许的屏幕误差，0 至 64 像素，0 保留源网格 |
| `filmic` | 布尔值，是否默认使用电影色调映射 |
| `filter` | `off`、`convex`、`vignette`、`mono`、`cinema`、`warm`、`cool`、`sepia` |
| `strength` | 滤镜强度，0 至 100 的整数 |
| `dlss` | `disabled` 禁用，`available` 允许玩家请求，`prefer` 优先尝试 |
| `dlss_mode`、`dlss_model`、`rr_model`、`ray_reconstruction` | [重建档位、模型提示与降噪](dlss.md#选择构建和显卡) |
| `dlss_target` | [动态输入分辨率](dlss.md#动态输入分辨率)，0 固定输入，30 至 1000 设置每秒实际渲染帧数目标 |
| `frame_generation`、`frame_target`、`reflex` | [窗口帧生成、目标刷新率与低延迟](dlss.md#窗口和帧生成) |

`prefer` 对应 Bid 的 `prefer_dlss=true`。完整客户端优先尝试打开 NGX 设备，缺少前提条件或设备创建失败时保留项目的光追与抗锯齿配置。它不保证之后每一帧的 NGX 调用能够成功。脚本的 `allow_dlss=false` 始终生效。玩家显式选择抗锯齿、超采样、重建方式或渲染比例会覆盖优先尝试策略。`--dlss on` 仍要求提供器实际可用。浏览器沿用 WebGPU 或 CPU 光追。桌面 Live 版可加载配套模块，显式设置 `--aa` 为其他算法或指定 `--rays` 宽度会覆盖优先策略。

文件最大 8 KiB。类型错误、未知、重复或越界字段会中止游戏启动并返回错误。独立的 `tenon render` 可用 `--graphics FILE.json` 读取相同的配置。显式传入的 CLI 选项优先，文件缺失、重复指定或格式错误会返回 2。游戏启动器保留自己的项目配置。参见[本机渲染与画质比较](ide.md#在完整客户端比较画质)。

```sh
tenon render --scene assets/Stage.tnm --graphics assets/tenon.graphics.json \
  --backend cpu --dlss off --width 640 --height 360 --quality live --denoise \
  --bounces 1 --frames 3 --trace Stage.json -o Stage.png
```

## 验收 DLSS

可按[DLSS 操作与实机验收](dlss.md)测试超分、DLAA、光线重建、帧生成及低延迟。只核对超分时可运行 `tenon qualify run --require rtx --require dlss --build candidate -o GPU.json`，见[设备验收](production.md)。只有 NGX 调用与 Vulkan 输出回读均成功，启用了 `TENON_NGX_TRACE=1` 的进程才会输出该帧的输入尺寸、输出尺寸和历史重置信息。普通运行不输出逐帧记录。

## 接入提供器

实现 `Provider` 的 `supported()`、`evaluate(packet)`、`release()`，再调用 `capture.stage.attach(instance)`。更换提供器时会释放旧实例。`Stage` 通过共享的集合记录帧号，兼容 Bid 按值传递的游戏绘制回调。只有在成功写满整个目标后才发布该帧。

- `Frame.handle` 是 Tenon 帧句柄。它不能直接当成 Vulkan 对象或 CUDA 指针使用。
- `source_width`、`source_height` 表示输入大小，`output_width`、`output_height` 表示输出大小。颜色始终在线性空间。`exposure` 为 EV，`seconds` 为帧间隔。
- `color(x,y)`、`normal`、`roughness`、`depth` 和 `specular_distance` 读取输入。深度是沿视线的正线性深度，未命中为 0。法线采用世界坐标。
- `motion(x,y)` 指向上一帧，单位为内部图像像素，X 向右、Y 向下。`jitter` 也是内部像素单位。引擎自有时域路径按中心射线计算几何通道。NGX 路径的辅助面与颜色对齐，运动向量排除抖动本身。
- `camera(k,previous)` 读取当前或上次提交的相机参数。每组四个数，依次为位置及正交标志、缩放后的右轴、上轴、前轴和镜头参数。镜头组为光圈、焦距、近裁剪和远裁剪。
- `reset` 指示首帧、相机跳切或输出尺寸变更。时域提供器应清理自己的历史。启用 `stage.temporal` 后可用 `prior(x,y)` 读取上一帧的输出。仅在历史有效时使用。
- 改变分辨率或启用时域时阶段自动分配独立输出。同分辨率自定义过滤器也可主动调用 `begin_output()`。用 `put(x,y,rgb)` 按行写满，越界、逆序、非有限数或缺失像素都会导致失败。
- 自有驱动程序应在销毁渲染上下文前调用 `capture.stage.close()`。`tests/bid/provider.bid` 和 `tests/bid/temporal.bid` 覆盖生命周期、尺寸、遮挡与重置。

## 可选 NVIDIA NGX 构建

默认的 Linux x86-64 Vulkan 构建支持[运行时加载模块](dlss.md#使用安装好的-linux-客户端)，可用 `-DTENON_DLSS_MODULE=OFF` 关闭。显式设置 `TENON_DLSS_SDK` 时，完整客户端优先使用直接链接的实现。若本地已有可使用的 Linux x86-64 DLSS SDK，根目录需有 `include` 下的 Vulkan 超分、光线重建和帧生成头文件，以及 `lib/Linux_x86_64/libnvsdk_ngx.a`。CMake 不下载 NVIDIA SDK 或打包其动态运行库。发布项目应配置自己的 NGX 项目标识和相应的运行环境。

```sh
cmake -S . -B build-ngx -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DTENON_VULKAN=ON -DTENON_DLSS_SDK="$DLSS_SDK" -DTENON_NGX_PROJECT_ID="$NGX_PROJECT_ID"
cmake --build build-ngx --parallel 2
./build-ngx/bin/tenon --list-devices
./build-ngx/bin/tenon verify --backend nvidia
ctest --test-dir build-ngx -R 'vulkan.transfer|vulkan.dlss' --output-on-failure
```

在执行前设置 `DLSS_SDK` 为本地 SDK 路径，`NGX_PROJECT_ID` 为项目 UUID。可用 `--backend nvidia --upscaler dlss` 请求 DLSS Super Resolution。质量模式预估单边比例为 2/3，自动档按驱动建议尺寸分配。手动比例接受 0.333 到 1.0，要求输出至少 32 × 32。实际可用尺寸由运行时能力检查决定。CPU、AMD、缺少 SDK 或没有合适 NVIDIA 设备时不会改用其他算法冒充 DLSS。

Bid 提供器在 `engine/render/ngx.bid` 中生成 Halton 采样偏移。原生适配器按帧句柄获取 Vulkan 设备，协商扩展并准备浮点 HDR 颜色、投影深度、低分辨率像素运动向量和独立输出图像。未经 CPU 改写的输入和无界面的 Vulkan 显示图可以留在设备上，详见[导出和回读条件](dlss.md)。常规尺寸变更需要重建资源，动态分辨率会复用同一组资源并传入当前有效区域。镜头跳切或透视与正交投影互切后，采样序列从第一点重新开始，提供器的帧号继续递增。透视相机下，天空运动矢量使用朝向和视场变化，排除相机平移与投影抖动。

测试中的 `vulkan.transfer` 可在软件 Vulkan 上检查上传、格式、同步和回读。`vulkan.dlss` 仅在 NGX 构建启用，缺少兼容显卡会跳过。编译通过或图像传输成功均不能证明 DLSS 已经在 RTX 上运行。`vulkan.guides` 和 `compute.guides` 检查光线重建辅助面的跨分块传输，`vulkan.reprojection` 和 `compute.reprojection` 检查普通超分的深度与运动矢量在降噪边沿的拼接。`vulkan.tonemap` 和 `compute.tonemap` 用已知 HDR 图逐通道核对四条曲线、错误检测、按需读回和帧生成输入。`vulkan.tonemap_window` 和 `vulkan.presentation` 通过窗口像素检查交换链呈现与重绘。`vulkan.timings` 使用模拟驱动的计时记录。

NGX 构建额外提供 `ctest --test-dir build-ngx -R '^render.ngx_arguments$'`。测试调用实际适配代码和本地 SDK 的头文件辅助函数，记录功能创建与求值参数。覆盖五组重建档位、光线重建、2 至 6 倍帧生成、动态输入和故障清理。测试可执行文件没有链接 NGX 运行库，不计入设备验收。
