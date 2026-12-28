# Tenon 更新记录

## 0.4.0 · 2026-12-28

这是 Bid 引擎的开发版。旧 CMake 工程曾用过 0.3.0，早期 Bid 工程声明的是 0.1.0。0.4.0 统一 SDK 与构建版本。新游戏自己的初始版本仍为 0.1.0。已有工程先看[升级与兼容](guides/compatibility.md)。

### 开发和调试

- 两份源码可以并排编辑，Alt F12 在另一栏打开 Bid 定义。每个文档独立撤销，重新打开同一工程时恢复选区、分栏和阅读位置。

- 编辑器增加[操作设置](guides/ide.md#操作设置)，可选键盘、鼠标右键、PlayStation 或标准手柄按钮并改绑，预览网页触屏布局、修改按键提示。试玩和导出读取同一份工程配置。修正排练场的 W 键环绕操作。

- [多层导航](guides/navigation.md)保留坡道高度，支持单向和双向动作连接与空间索引。可在命令行或离线 HTML 里用同一份 Bid 逻辑检查路线、封路和切换电梯。
- 工作台和 `tenon assets --pack` / `--unpack` 支持[跨工程资源包](guides/prefabs.md#跨工程资源包)。迁移嵌套预制体、合并基准和分区依赖时，可先核对文件冲突与清单变化。修复了已登记的内置模型被误报为缺失的问题。
- [项目编辑器](guides/ide.md)内置 Bid 源码导航、作用域检查与重命名、资源库、场景变换、动画状态机和过场时间轴。可在未保存的镜头上预览关卡，导出带语音的 MP4 或 WebM。子午庭和排练场附示例影片工程。
- 支持[层级多选和拖框](guides/ide.md#多选和成组)、成组、对齐均分、分支复制与保留世界姿态的换父级操作。可以打包[便携编辑器](guides/offline-editor.md)。
- 编辑器能保存、组合、逐层拆分和同步[预制体](guides/prefabs.md)，显示覆盖项和冲突。`tenon assets` 能追踪引用、定位缺失文件、[移动文件、重命名或迁移整个目录](guides/prefabs.md#移动资源)，移动前支持预览。
- [动画状态机](guides/motion.md)可视化预览骨骼、过渡条件和混合。[多边形导航](guides/navigation.md)支持分步搜索、门和小队避让。
- [过场曲线](guides/ide.md#曲线编辑)支持镜头、物体、调色、灯光和材质轨道。可拖动贝塞尔手柄、按当前值插入关键帧。
- 网页和便携编辑器提供[资源移动预览](guides/ide.md#管理文件与历史)。移动文件夹时可以逐文件对比引用修改，遇到另一个窗口写入时整批取消。
- [游戏界面设计器](guides/hud.md)支持多种比例、九点锚定、图片和字体、双语按钮、运行时进度和交互回放。依赖图会追踪界面资源与过场音轨。
- [脚本检查点](guides/script-debug.md)可观察公开状态、设置条件断点、单步继续和离线复查轨迹。
- 增加可恢复的[存档迁移](guides/saves.md)、跨端共享刚体求解器和长音频的[分页解码](guides/audio-animation.md)。
- [双人示例](guides/networking.md)包含本地房间服务和输入确认。轻量桌面客户端可用 `--headless --realtime` 运行联机测试。

### 画面与资源

- `tenon film INPUT.exr --review` 可打包[离线画质检查页](guides/film.md#离线检查页)，支持触控分屏、像素读数、噪声分布及参考图误差统计。
- 多采样路径使用[方差引导降噪](guides/rendering.md#写实摄影)，按每个像素的路径波动调整亮点抑制和相邻像素权重，减少细小反射被压暗的情况。
- Linux 完整版可用 `--save-film` 导出[多通道 OpenEXR](guides/film.md)，保留线性光照、采样方差、运动和材质信息。`tenon film` 可以离线重做降噪、快门和调色。

- [增量导入](guides/imports.md)能在构建时刷新压缩网格、几何分页、导航和流送贴图，支持工作台更新及离线检查。
- `tenon mipmap` 烘焙[流送贴图](guides/mip-streaming.md)，可以按场景设置逐帧读块限制和驻留预算。Vulkan 和 WebGPU 可在设备上复用常驻层，在帧报告里追踪传输、回收和失败。
- [虚拟网格](guides/virtual-mesh.md)能根据 Vulkan 堆预算、WebGPU 缓冲上限和场景占用调度 GPU 顶点页，支持[多地形](guides/detail.md)和[区域预读、分帧准备与切换](guides/regions.md)。
- [《林廊》](guides/cloister.md)展示路径预取和同一展廊的远近两套关卡。网页提供有界的预取队列，轻量光追限制加速树叶节点面数。帧分析器可检查加速树、分区缓存、纹理上传与驱动预算。
- [世界分区](guides/regions.md)可同时装入多个相邻子关卡，支持按空间范围生成清单，在资源图中比较区域覆盖、文件复用和预计读块。
- [glTF 管线](guides/scenes.md)新增 KHR 和 EXT meshopt 解码。`tenon meshpack` 支持无损压缩自包含 GLB。
- 球体、圆环面、圆柱和空心环可在编辑器或关卡中独立设置环向分段数。
- [《余晖》](guides/optics.md)可通过 `--template optics` 创建，支持环绕和切换特写。
- 玻璃支持按实际光程吸收颜色，glTF 可读写 `KHR_materials_volume` 的衰减参数。
- 完整桌面版的实时预设、WebGPU、轻量 Vulkan 与 CPU 光追支持[透明介质](guides/live-rays.md#折射玻璃)的双面折射、全内反射与带色阴影。
- WebGPU 继续使用计算光追。可启用[多线程 Wasm](guides/web-workers.md)并行执行 CPU 光追和摄影任务。完成的游戏可释放 Wasm 内存和计算缓冲区。

### 交付

- 可单独构建 [Linux ARM64 游戏和轻量 SDK](guides/arm64.md)。Web、Windows x86-64、Linux x86-64 保留原有 `all` 目录布局。
- [安装包工具](guides/installers.md)生成 MSI、DEB 和 SHA-256 清单。签名需要发行方自己的证书和密钥。
- [设备验收](guides/production.md)区分物理设备、软件图形后端和未验证项目。支持带游戏的 Windows 双击测试包、可选 NGX 帧证据、移动触控、手柄与双声道检查。
- 恢复独立的旧版生命周期 ABI v1 构建。依赖准备脚本使用固定 Bid 提交与带摘要校验的源码包。

### 验收范围

使用 QEMU、Wine、软件 Vulkan、浏览器软件适配器得到的结果只覆盖对应路径。RTX 上的 DLSS、原生 Windows、Android、实体手柄和实际声道仍需目标设备验收。更多限制见[生产检查表](guides/production.md)。

## 版本与发布节奏

- 主分支按可独立回归的改动提交。已发布的功能批次递增次版本，兼容性修复递增补丁版本。1.0 之前每次更新都说明存档、资源格式和 API 的兼容范围。
- 发布前核对 `bid.mod`、CMake 的 `CMAKE_PROJECT_VERSION`、`tenon --version` 和新建工程的 `require tenon`。执行[构建和回归](CONTRIBUTING.md)及本次变动涉及的跨端测试。记录无法覆盖的硬件和缺失的签名。
- 使用与清单一致的带注释 Git 标签 `vX.Y.Z` 标记通过检查的提交。针对同一标签的修复应发布新的补丁版本。不要移动既有标签。
