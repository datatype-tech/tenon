# Tenon Mortis

Tenon 是榫，向外伸出；Mortis 是卯，向内承纳。引擎名为 Tenon，光追模块
名为 Tenon Mortis：光线从场景的榫头射入卯眼，返回辐亮度。

这不是装饰性命名。模块内部用一套真实的“榫卯”约束来描述帧结构：

| 结构 | 代码 | 含义 |
| --- | --- | --- |
| 榫头 | `JoineryRole::Tenon` | 一个 pass 产生的资源，向外提供 |
| 卯眼 | `JoineryRole::Mortise` | 一个 pass 消费的资源，向内接收 |
| 肩 | `JoineryShoulder` | 接触面约束：资源种类、格式、尺寸、必需 usage |
| 纹 | `JoineryGrain` | 资源自身的实际属性；纹不合肩，装不上 |
| 试装 | `JoineryGraph::dryFit` | 执行前验证每个卯眼恰好有一个更早的榫头，且肩完全贴合 |
| 装配 | `JoineryGraph` | 帧的有向结构；不通过试装就不创建管线、不提交命令 |

`Tenon Mortis` 的帧图是三个装配件：

```text
BuildScene  --tenon(scene)-->  TraceRays  --tenon(radiance)-->  Present
                 mortise(scene)                 mortise(radiance)
```

`BuildScene` 是 BLAS/TLAS 的构建结果；`TraceRays` 消费 TLAS、写辐亮度；
`Present` 消费辐亮度、写交换链。任何格式、尺寸或 usage 不匹配都会在
`tenon_mortis_create` 内被拒绝，而不是留到 GPU 上产生未定义行为。

## 纯光追契约

- 设备必须启用 `VK_KHR_acceleration_structure`、
  `VK_KHR_ray_tracing_pipeline`、`VK_KHR_deferred_host_operations`、
  `VK_KHR_buffer_device_address`，并具备对应 feature。
- 不提供光栅化回退。能力不足时 `tenon_mortis_create` 失败并给出明确错误。
- 现有 clear-frame renderer 只用于调试窗口和交换链，不是渲染回退路径。
- `tenon_mortis_trace` 的三角形单 bounce 路径只保留为装配冒烟测试；产品帧入口
  `tenon_mortis_render_frame` 复用离线 GPU PBR 场景与 shader，仍不是完整 path tracer。

## 模块边界

```text
MortisApi.cpp              C ABI：create/destroy/frame/readPixels/capabilities
JoineryGraph.h/.cpp        榫卯图与 dry fit
MortisBuffer.h/.cpp        设备/主机可见 buffer 与 device address
MortisScene.h/.cpp         三角形 BLAS/TLAS 构建
MortisShaderCompiler.*     GLSL → SPIR-V（RT、vertex、fragment）
MortisShaders.h            当前 RT shader 源码
MortisPipeline.*           描述符、RT pipeline、SBT、trace
MortisPipelineBuild.cpp    pipeline 创建（拆分以保持文件预算）
MortisShaderBindingTable.cpp SBT 布局与填充
MortisTarget.*             旧三角形路径 storage image、布局转换、读回
MortisFrameTracer.*        共享离线场景的窗口帧驱动
MortisFramePresent.cpp     acquire、fullscreen tone map、present
MortisFrameReadback.cpp    HDR 按需读回、CPU resolve 与 RGBA8 转换
MortisPresentPipeline.*    PBR Neutral GPU tone-map graphics pipeline
MortisPresentPipelineBuild.cpp tone-map pipeline 创建（拆分以保持文件预算）
MortisPresentShaders.h      fullscreen tone-map shader 源码
MortisFrameCopy.*          交换链布局转换、copy/blit
MortisTracer.*             旧三角形路径的帧同步、trace、present
MortisTracerReadback.cpp   旧三角形路径像素读回
```

依赖方向：`Mortis* -> render/VulkanContext -> Vulkan`。Mortis 不拥有
`TenonRenderer` 的 `VkDevice` 和交换链，只借用；这保证设备、窗口和交换链
仍由渲染器统一管理。

## Vulkan 入口加载

当前仓库自带的 Vulkan Loader 不导出 KHR 光追入口，因此
`render/VulkanRayTracingFunctions.cpp` 用 `vkGetDeviceProcAddr` 显式加载：

- `vkCreateAccelerationStructureKHR`
- `vkDestroyAccelerationStructureKHR`
- `vkGetAccelerationStructureBuildSizesKHR`
- `vkCmdBuildAccelerationStructuresKHR`
- `vkGetAccelerationStructureDeviceAddressKHR`
- `vkCreateRayTracingPipelinesKHR`
- `vkGetRayTracingShaderGroupHandlesKHR`
- `vkCmdTraceRaysKHR`

任何入口缺失都会让 `rayTracingEnabled()` 为 false，Mortis 创建失败，
不会在运行时留下空函数指针。

## C ABI

公共头：`include/tenon/TenonMortis.h`。

```c
TenonMortisCapabilities caps = {0};
caps.struct_size = sizeof(TenonMortisCapabilities);
tenon_renderer_mortis_capabilities(renderer, &caps);
if (!caps.ray_tracing_supported) { /* clear error */ }

TenonMortisDesc desc = {sizeof(TenonMortisDesc), 4};
TenonMortis* mortis = tenon_mortis_create(renderer, &desc);
while (running) {
    tenon_engine_poll_event(engine, &event);
    if (tenon_mortis_render_frame(mortis, &frame, &image) != TENON_OK) {
        break;
    }
}
tenon_mortis_destroy(mortis);
```

- `TenonMortis` 借用 `TenonRenderer`；销毁顺序为 Mortis → Renderer →
  Window → Engine。
- `tenon_mortis_render_frame` 是产品入口：它复用离线 GPU 场景与 shader，
  在 GPU 上完成 PBR Neutral tone map 并写入交换链，不经过 CPU 读回。不要同时
  调用 `tenon_renderer_begin_frame` / `end_frame`，renderer 会返回明确错误。
- 交换链在窗口 resize 后自动重建；窗口事件通过公共 `TenonEvent` 暴露键盘、
  鼠标、焦点和尺寸变化，相对鼠标由 `tenon_window_set_relative_mouse` 控制。
- `tenon_mortis_read_pixels` 只在调用时把 HDR 读回主机，走与离线导出相同的
  resolve 和 RGBA8 转换，用于测试和截图。
- 所有描述/输出结构带 `struct_size`；大小不匹配直接拒绝。

## 文件与命名约定

- **文件名使用 PascalCase，并且必须具体**。禁止 `util.cpp`、`common.h`、
  `stuff.cpp` 这类泛化名字；名字要能说明职责，例如
  `MortisShaderBindingTable.cpp`、`VulkanRayTracingSupport.cpp`。
- **类型**：PascalCase，例如 `MortisPipeline`、`JoineryGraph`。
- **函数/方法**：camelCase，例如 `createAcceleration`、`dryFit`。
- **成员变量**：camelCase 加尾下划线，例如 `pipeline_`、`target_`。
- **常量**：`k` + PascalCase，例如 `kTriangle`、`kMortisRayGenShader`。
- **C ABI**：`tenon_` + snake_case，例如 `tenon_mortis_trace`；C 头文件
  保持 C99 可编译，不包含 C++/SDL/Vulkan 类型。
- **宏**：`TENON_` 前缀。
- **单文件上限 300 行**，按职责拆文件；`tools/CheckSourceLength.py` 检查
  `include/`、`core/`、`platform/`、`render/`、`mortis/`、`scene/`、`asset/`、
  `input/`、`tests/`、`samples/`。

## 验证

```sh
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DTENON_ENABLE_MORTIS_TEST=ON
cmake --build build-release --parallel 2
ctest --test-dir build-release -R 'tenon_mortis_smoke|tenon_joinery' \
  --output-on-failure
```

- `tenon_mortis_smoke` 使用 SDL3 `offscreen` 驱动和真实 Vulkan 设备，
  构建 BLAS/TLAS、编译 RT shader、创建 pipeline/SBT、trace 一帧，读回
  中心像素并检查命中颜色。
- `tenon_joinery_dry_fit` 覆盖 fitted、missing tenon、grain mismatch、
  duplicate tenon 四种装配结果。
- 当前验证环境为 lavapipe（软件 Vulkan），它支持完整 KHR 光追扩展；
  真实高端 GPU 上仍需独立性能与驱动验证。

## 当前边界

Tenon Mortis 已具备窗口/离线共享的 GPU PBR、软阴影、SSAA、AOV、
一次漫反射反弹、一次镜面反射、程序化云层和深度校验的时域重投影；
离屏 Vulkan 路径另有设备端联合双边降噪。
渲染链路为“场景上传 → BLAS/TLAS → RT pipeline/SBT → trace → tone map →
swapchain”，窗口和离线在相同设置下逐字节一致。

仍未实现或仍属试验性质：

- 时域重建有亚像素 jitter 和深度校验，但没有邻域裁切或光学流，不是 TSR/DLSS 的替代品。
- 设备端降噪目前只接在离屏 Vulkan 输出上，窗口路径没有降噪开关；CPU 参考仍用主机 OIDN。
- GPU 仍每帧重建 BLAS/TLAS，没有持久化场景或 Nanite 类虚拟几何。
- PBR 传输是单段 IOR 折射，没有玻璃厚度、色散、纹理采样、分层材质或体积散射。
- 基础游戏示例只验证输入、碰撞、交互和窗口呈现，不是完整游戏框架。
