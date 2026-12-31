# 静态模型分页

Tenon 的 TVG1 文件把同一静态网格的多个精度层级组织成二叉树。渲染时，Bid 根据相机、实体变换和屏幕误差为每个实例选择细节。视野外的簇仍保留粗网格，镜面反射和阴影射线都可以命中。适合不同距离能看见的雕像、岩石、建筑等静态物件。

## 构建和检查

在仓库根目录执行以下命令。输出文件名需要尚未使用。

```sh
model=samples/meridian/assets/marble_bust_01/marble_bust_01.gltf
./build/bin/tenon cluster "$model" --list
./build/bin/tenon cluster "$model" --part 0 -o build/Marble.tvg
./build/bin/tenon render --scene build/Marble.tvg --width 640 --height 480 \
  --spp 4 --bounces 2 --backend cpu -o build/Marble.png
```

- 输入支持 glTF 2.0 的 `.glb` 和 `.gltf`。多部件文件需用 `--list` 查出序号，再用 `--part N` 为每个部件单独构建。仅有一个部件时可省略序号。有动画、蒙皮或形变的模型应沿用原来的动态网格流程。
- 文件储存局部坐标、法线、两组 UV 和索引。场景负责变换、材质、贴图和碰撞。直接查看 TVG 使用默认材质、双光源和自动构图，缓存为 32 MiB。
- 文件同时存储叶子和各级简化网格，因此磁盘体积可能增加。示例的 17,456 个三角形分为 263 个叶子，连同父节点共 525 页，文件约 2.04 MiB。根节点保留 2,196 个三角形。

## 在编辑器制作

1. 在资源管理器中导入模型。对于分离式 glTF，连同外部缓冲和纹理一起导入原文件夹。双击模型，点击工具栏的「生成分页网格」。也可以右击资源进入。
2. 选择部件，核对三角形数量，在 `assets/` 下填写新的 `.tvg` 路径。生成时保留原模型和已有文件。部件序号与命令行一致。自动化流水线可以调用 `tenon cluster FILE --inspect` 取得 `canBake` 和 `parts` JSON。
3. 本机编辑器从已保存的源文件生成，并复核外部缓冲和贴图。网页和便携版在独立 Worker 中运行相同的 Bid 分层与 C 编码器，单个输出文件最多 32 MiB。工程变更与产物冲突时需重新检查。浏览器保存后可从「导出」下载整个工程 ZIP。
4. 生成成功后自动进入查看器。拖动旋转，滚轮缩放，点选单页。切换素模、分页、层级或线框。优先使用 WebGL 2，环境不支持时由 CPU 绘制。检查整份文件时会依次校验每一页。
5. 修改屏幕误差、缓存、显存和每帧读取数。「根页」模拟刚打开的状态。「下一帧」增加一次读取额度。「完成」显示该预算内的最终细节。页数据统计与命令行一致，文件头和目录另计。这个面板模拟单实例的冷缓存，切换相机后会重新估算。
6. 先打开目标关卡，再从查看器按「放置到场景」。编辑器把参数写进关卡草稿，按撤销可移除这次放置。按实际比例设置变换并在检查器绑定材质。同一关卡中多个模型共享顶点池，最终分配以实际关卡渲染为准。

[对影](counterform.md)已有可运行的双实例关卡。选择同一份 TVG 的远近实例，调整材质或改变共享预算，查看最终细节。

## 在关卡中使用

将以下文本保存为 `build/Study.tnm`，与上述 `Marble.tvg` 同目录。

```text
level Study {
    entity Camera { type=camera; pos=0,0.25,0.87; target=0,0.22,0; fov=37; }
    entity Sun { type=sun; direction=-0.53,-0.83,-0.53; color=1.8,1.55,1.32; angle=3; }
    entity Statue {
        type=paged; src="Marble.tvg";
        color=0.72,0.6,0.52; metallic=0.08; roughness=0.3;
        cache_kib=4096; load_pages=8; error_px=0.75;
    }
}
```

```sh
./build/bin/tenon render --scene build/Study.tnm --window --backend auto
./build/bin/tenon render --scene build/Study.tnm --frames 48 --width 320 --height 180 \
  --spp 1 --bounces 0 --backend cpu -o build/study.png
```

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `cache_kib` | 8192 | 每份文件的解码缓存上限，取 1 至 524288 的整数，至少要容纳根页 |
| `gpu_kib` | 98304 | 场景共享的 TVG 顶点预算，6 至 98304 的整数。可只在一个实例设置，多个实例指定时数值必须相同 |
| `gpu_pool_kib` | 省略 | 共享图形缓冲的软目标，1 至 16777216 的整数。多个实例指定时数值必须相同 |
| `load_pages` | 16 | 每次提交视图时，最多额外读入 1 至 65535 页。打开文件时单独读取目录和根页 |
| `error_px` | 0.75 | 目标投影误差为 0 至 64 像素，设为 0 会请求全部叶子。正数 `--detail-px` 可覆盖此值 |

[示例游戏](../tests/portable/paged.bid)也可以通过 `scene.geometry.pages.attach(scene.world,id,file,material,kib,rate,pixels)` 添加部件。将 TVG 放在工程的 `assets/` 下，用 `tenon.engine.assets.library.project()` 取得资产根目录。相同场景内对同一路径的实例共享缓存和读入预算，三个参数应保持一致。调用 `scene.release()` 会关闭缓存及文件。

## 显存预算与调度

可以在载入关卡后调用 `scene.geometry.pages.budget(kib)`。设为 768 时，整个场景的分页模型合用 128 个槽位。每个槽位容纳最多 32 个三角形，按完整渲染器最宽的顶点布局预留 6 KiB。最后不足 6 KiB 的部分不参与分配。多个实例先各自保留根页。两个子页都能容纳且已读入时才替换父级。所有根页都放不下时提交失败并提示增加 `gpu_kib`。CPU 光追同样执行可见集预算，便于复现构图。

- 调度器先为全部可见实例预留根页，再按当前相机的投影误差从大到小细化候选页。近处细节不再受实体声明先后顺序支配。同一资源的实例共享读取额度和解码缓存。
- 解码页使用双向链表维护最近访问顺序。每帧切换访问序号，当前仍需的页被固定并移到队尾。淘汰时只检查队首，若该页也被固定，则没有可淘汰的页。根页常驻，子页只读到一半时继续画父页。
- 轻量版 Vulkan 和 WebGPU 的顶点缓冲使用相同的槽位分配器。槽位按需增长，打包顶点实际每槽 4,608 字节。先对整帧命中项逐字节核验并固定，再使用空位或淘汰最久未用的槽。变换、法线、材质或对象身份改变时重写对应的块。只写发生变化的区段，缓冲重建时恢复整个有效布局。面索引重映射到新位置，CPU 拾取和 BVH 保持原三角形顺序。宿主保留一份顶点副本。
- Linux 完整渲染器的计算光追和硬件光追路径直接使用连续图元编号。复用已有的 Vulkan 缓冲和加速结构分配，比较每 32 个三角形的数据并更新有变化的区段。几何变化仍会重建加速结构。`--inspect` 中的 `vertexWritten` 和 `vertexBytes` 是本次渲染写入及已分配的顶点字节数。
- 轻量桌面追踪的 `args.pool` 和 Web 追踪的 `buffers.pool` 记录活跃块、常驻块、分配容量、上限、命中和淘汰。`written` 是本帧顶点缓冲写入字节数，混合场景包括未分页的动态顶点。可用 `tenon frames` 查看和导出对照数据。`pages.pool.active()` 与 `pages.pool.limited()` 返回本轮选择的槽位和因预算未执行的细化次数。
- 此上限只约束 TVG 的顶点池。其他几何、索引、加速结构、纹理、历史帧、宿主副本和驱动对齐仍需独立预留。非一致内存可能需要刷新整个映射。记录的写入量与物理总线流量可能不同。

### 根据设备余量改变细节

`scene.geometry.pages.shared(65536)` 给引擎跟踪的图形缓冲设置 64 MiB 目标，传 0 取消。它与顶点硬上限 `gpu_kib` 同时生效。每次上传后从目标扣除已知池外缓冲，包括普通模型、纹理、画面和场景数据，再计算可容纳的顶点槽位。CPU 路径没有设备读数，只按指定的数值选择细节。

- 完整和轻量 Vulkan 路径在驱动支持 [VK_EXT_memory_budget](https://docs.vulkan.org/refpages/latest/refpages/source/VkPhysicalDeviceMemoryBudgetPropertiesEXT.html) 时，首帧及之后每 30 次渲染查询顶点缓冲所在堆的预算与进程用量估计。启动时以最大的本地堆预估。给 TVG 的份额为剩余预算加上可回收的顶点池后取八分之一，给其他资源留出空间。
- WebGPU 使用 [GPUDevice.limits](https://www.w3.org/TR/webgpu/#limits) 的 `maxStorageBufferBindingSize` 和 `maxBufferSize` 中较小的上限，并统计计算缓冲。浏览器未提供物理堆余量，调试器会隐藏对应字段。没有预算扩展的 Vulkan 驱动同样使用绑定上限和应用侧计数。
- 收到更低的容量后，下一次选取可见页即会收缩。连续 30 次提交都有多余空间才自动增加槽位，镜头静止时也会更新。主动调整软目标会立即重算。根页优先于软目标，因此基础场景本身过大时仍可能分配失败。着色器、深度学习库、上传副本、驱动内部开销等不在引擎缓冲计数中。
- `tenon frames` 可检查每帧槽位上限、池外缓冲和驱动预算。脚本通过 `scene.geometry.pages.pool.memory(key)` 读取最近一次数据。0 至 6 依次为单缓冲上限、池外缓冲、可回收顶点池、堆预算、堆用量、采样次数、普通顶点与对齐占用。容量使用字节，堆预算为 0 表示缺少驱动估计。

## 随游戏分块交付

模型与贴图还可以按[区域表](regions.md)预取，两个机制可在同一工程中使用。

Web 目录、Windows 和 Linux 轻量版默认内嵌整个 TVG。需要缩小初始包时，在游戏工程的 `bid.mod` 旁创建 `tenon.stream`。每行从 `assets/` 开始列一个已生成的 TVG，使用正斜杠。空行和以 `#` 开头的行会忽略。下面的示例假定模型已放在 `Garden/assets/Marble.tvg` 并在关卡中引用。

```text
assets/Marble.tvg
```

```sh
./build/bin/tenon package Garden --target all -o Release
python3 -B portable/serve.py Release/web --port 8000
./build/bin/tenon package Garden --target web -o Garden.html
```

- 发布目录时保留 `pages/` 和全部相对路径。只需普通静态文件服务，可按二进制提供 `.tpg`。每块的文件名是内容的 SHA-256，更新游戏时先上传新块，再切换播放器。已有存档和旧页面仍在使用的块应保留。重新打包只收录当前清单指向的文件。
- 导出器保留目录与根页，按层级把其余页打包成最大 64 KiB 的文件，尽量把两个子页放在同一块。需保留大量边界的单页若超过 64 KiB，会和根页一起内嵌。Windows 和 Linux 轻量版从可执行文件所在目录同步读取。缺失或损坏的本地块会令读取失败。
- 网页最多并行请求 4 块，缓存最近使用的 64 块，编码数据最多 4 MiB。两个子页就绪后才替换父页。HTTP 请求失败时保持当前可绘制的层级，首次重试等待 1 秒，随后间隔加倍，最多 30 秒。`ticks` 固定步长模式会等待已提交的下载，正常交互可以继续。网络速度会影响某一帧的几何细节。需要完全确定的静帧时，请使用本地文件。
- 双击版 HTML 含全部块，首次使用时在本地解码。`tenon.stream` 不会减小这个文件的总下载量。完整 Linux 渲染器仍使用 `assets/` 下的原始 TVG。
- F3 导出的 `pages.blocks` 中，`received` 是收到并通过校验的网络数据字节数，`bytes` 是当前编码缓存字节数。`reads` 是从缓存复制到引擎的页数，`pending` 是正在传输的块数。`requests`、`failed`、`evicted` 分别记录请求、失败和回收次数。

[跨端分块测试](../tests/portable/stream.py)使用 525 页的雕像。原始 TVG 为 2,143,909 字节，内嵌部分为 111,456 字节，外部共有 36 块。在每帧最多解码一页的六帧测试中，WebGPU 和 Wasm CPU 各请求 4 块，共 203,264 字节。模拟 404 时仍能显示 2,196 个三角形的根页。场景、距离和预算变化会影响这些数字。

## 了解实际开销

- 一次细化需要两个子页。只有一个可用时仍显示父级，下一帧继续。当前视图使用的页和祖先受保护，预算不足时优先淘汰最久未用的页。无法再细化时保留可用层级。相机静止时只要还有待处理请求就会继续加载。
- `cache_kib` 只计算解码后的顶点和索引，另需给目录、编码资源、选中的世界空间三角形、光追加速结构和材质预留空间。页选择和解码由 CPU 处理。GPU 常驻顶点和 CPU 解码缓存独立管理。
- 单部件最多 524,288 个源三角形、65,535 个页。每进程可同时打开 64 份虚拟网格。实际可见三角形仍受目标渲染器的帧预算限制。
- 静帧或离线渲染需要确定的细节时，设置足够的 `cache_kib` 和 `load_pages=65535`。在示例中 `cache_kib=4096; error_px=0;` 可在首帧读完全部叶子，所有页解码后共 3,065,092 字节。
- F3 在窗口或浏览器中显示驻留页数。网页帧记录含 `pages.bytes`、`budget`、`readBytes`、`pending`、`limited` 与 `evicted`。命令行报告按文件列出相同信息。`pending` 表示等待后续加载的请求数，`limited` 表示当前视图受内存预算限制的请求数。
- [原生测试](../tests/cli/virtual.py)覆盖缓存回收、数据损坏、摄像机预览和三个后端。[导出测试](../tests/portable/paged.py)以每帧一页为限，验证相机转向、细化和网页调试记录。
