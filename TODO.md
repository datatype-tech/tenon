# Tenon TODO

Updated 2026-11-24 for API version 3. This file separates what is already
working from the renderer, asset and gameplay work that is still open.

## 已完成

### 平台与工程

- [x] CMake 3.28 / C++17 / Ninja 构建，依赖版本与 SHA-256 锁定。
- [x] 纯 C 公共 ABI，带 `struct_size`、不透明句柄和 `TENON_API_VERSION 3`。
- [x] SDL3 窗口、Vulkan 交换链、窗口 resize 后自动重建。
- [x] 键盘、鼠标、焦点、resize 事件，相对鼠标捕获，窗口标题与尺寸设置。
- [x] `TRuntime`、`TNSCoreRuntime`、可选 `TNSModRuntime`、`TDeps` 发布目标。
- [x] JobSystem、FrameArena、日志、错误状态和 TML 读写模块。
- [x] 实体组件场景图、层级变换、实例收集和场景到渲染桥接。
- [x] glTF 2.0 网格、节点、材质导入。
- [x] 24 项链上 CTest：ABI、输入、CPU/GPU 出图、AOV、CPU/GPU 降噪、时域、场景、glTF、窗口一致性。
- [x] 所有源文件不超过 300 行。

### 输入与玩法基础

- [x] 独立 `<tenon/TenonInput.h>` C ABI，不依赖窗口、渲染、SDL 类型或 Vulkan。
- [x] 命名动作、动作 id、按名称查找、每动作 8 个绑定和 0.95 上限死区。
- [x] 键盘、鼠标键、鼠标增量、手柄键、手柄轴绑定，数字与模拟量组合求值。
- [x] `begin_frame` / `process_event` / `end_frame` 帧契约，`pressed` / `released` 边沿。
- [x] 相对鼠标增量、绝对鼠标位置、焦点丢失清空和 `tenon_input_reset`。
- [x] 单手柄轮询、插拔检测、中性按钮枚举、扳机/摇杆和震动。
- [x] 无窗口输入测试，覆盖动作、绑定、边沿、焦点和错误路径。
- [x] 游戏示例拆分为主循环、会话、帧更新和共享世界；WASD/摇杆、奔跑、视角和重置。

### 渲染

- [x] 纯光追，不提供光栅回退。
- [x] Vulkan BLAS/TLAS、RT pipeline、SBT、运行时 GLSL → SPIR-V。
- [x] metallic-roughness PBR、发光材质、方向光/点光/聚光。
- [x] 方向光角半径软阴影、逐灯 shadow flag、多光源直接光。
- [x] 程序化渐变天空、太阳盘、程序化云层。
- [x] 一次漫反射余弦反弹，补足天空环境项和空间色溢。
- [x] 一次按粗糙度采样的镜面反射。
- [x] 带 IOR 的折射光线（TIR 时退化为反射方向）。
- [x] SSAA：内部/输出分辨率分离，CPU/GPU 共用 box resolve。
- [x] GPU 六类 AOV：深度、运动矢量、法线、反照率、粗糙度、高光命中距离。
- [x] CPU 参考路径的 OIDN RT 降噪。
- [x] Vulkan 离屏路径的设备端联合双边降噪；自动请求 depth/normal/albedo AOV，HDR 不经过主机回读。
- [x] 深度校验的时域重投影、历史缓冲、亚像素 jitter 和 18% 混合。
- [x] Khronos PBR Neutral、ACES fitted、Reinhard、none 四种 tone mapper。
- [x] 窗口 fullscreen GPU tone map，直接写交换链，不经过 CPU 回读。
- [x] `tenon_mortis_read_pixels` 按需读回 HDR，走与离线导出相同的 CPU resolve。
- [x] 窗口和离线使用同一 `VulkanOfflineScene` / `VulkanOfflinePipeline` / shader。
- [x] 相同分辨率、采样、seed 下窗口/离线逐字节一致；GPU 渲染与 PNG 导出一致。

### 示例与交付

- [x] 静态石廊出图：`samples/SunlitGallerySample.c`，1280×720，24 spp，2× SSAA。
- [x] 可玩的第一人称石廊关卡：WASD/左摇杆、Shift/右肩键、鼠标/右摇杆、R/Back 重置、6 个收集物、碰撞。
- [x] [TenonGallery.png](artifacts/TenonGallery.png) 作为当前画面基线。
- [x] README、渲染架构、输入与玩法、Mortis 架构、Scene/Assets 和 DLSS 预留文档。
- [x] 分块提交并推送到 `origin/main`，本地 AI 协作文件不进入版本控制。

## 下一阶段

### 画面与重建

- [ ] 窗口路径的降噪开关和时域降噪；当前设备端滤波器只接在 Vulkan 离屏输出上。
- [ ] TAA 邻域裁切、方差估计和光学流；当前只有深度校验和固定 18% 混合。
- [ ] TSR / DLSS / FSR 适配器；当前只保留 `RenderTemporal.h` 契约和自研时域路径。
- [ ] 多次反弹漫反射 GI 或 radiance cache；当前只有一次反弹。
- [ ] 纹理采样、UV 变换、法线/粗糙度贴图和材质分层。
- [ ] 体积散射、吸收介质、真实玻璃厚度与色散。
- [ ] 局部曝光/自动曝光和更完整的色彩管理。

### 几何与性能

- [ ] 持久化 GPU 场景，避免每帧重建 BLAS/TLAS。
- [ ] GPU-driven 实例更新、BLAS compaction、异步加速结构构建。
- [ ] Nanite 类虚拟几何/LOD 和可见性缓冲。
- [ ] bindless 材质/纹理表。
- [ ] GPU timestamp、帧预算和窗口路径的多帧并行。

### 窗口与运行时

- [ ] 窗口 AOV 读回 API；AOV/降噪目前只通过离线 GPU 路径暴露。
- [ ] 多窗口和多交换链的完整生命周期验证。
- [ ] 输入配置化重绑定、菜单/游戏动作上下文、IME、多手柄和可访问性。
- [ ] 全屏/无边框/显示选择与 DPI 变化处理。
- [ ] 崩溃恢复和 GPU 设备丢失恢复。

### 游戏与内容

- [ ] 骨骼动画、动画状态机和蒙皮上传。
- [ ] 物理、碰撞形状、角色控制器和触发器。
- [ ] 音频设备、空间声学和混音总线。
- [ ] 网络、WebSocket 和多人同步。
- [ ] 游戏 UI、ImGui 工具层和运行时资源热重载。
- [ ] 用真实资产替换当前的程序化示例场景。

### 验证

- [ ] Windows + 真实 GPU 的构建、驱动和性能验证。
- [ ] 参考图/金图回归，而不是只比较窗口与离线。
- [ ] 低采样、运动相机、透明材质和断帧历史的专项测试。

## 常用验证

```sh
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure
SDL_VIDEODRIVER=offscreen ./build-release/samples/tenon_game_sample --frames 3
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2
```

当前已知边界：渲染器仍是“直接光 + 一次漫反射 + 一次反射/折射”，时域是
基础累积而不是 TSR；输入模块已独立但还没有配置化重绑定、IME 或多手柄槽位；
示例关卡用于验证输入、碰撞和呈现，不是完整游戏框架。
