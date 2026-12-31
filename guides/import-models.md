# 导入模型与压缩网格

返回[创建场景](scenes.md)。

## 导入 glTF 2.0

`--scene path/to/asset.gltf` 和 `--scene path/to/asset.glb` 读取默认场景、首个场景或无场景时的根节点。没有相机时按世界包围盒构图，没有灯光时增加一盏方向光。

- 支持节点矩阵或 TRS、多个图元、索引和非索引三角形、三角带、三角扇。缺少法线时使用面法线。无效或重复的名称会生成唯一块名，原名存为 `label`。
- `KHR_materials_volume` 支持非零 `thicknessFactor` 启用体吸收，读取 `attenuationColor`、`attenuationDistance`，使用光线实际穿过实体的距离。暂不读取厚度纹理。快照导出用 `thicknessFactor=1` 标识有参考厚度的介质，保留距离与透光色。
- 支持首个相机、`KHR_lights_punctual`、金属度与粗糙度、透射及折射率因子。基础色、金属度与粗糙度、自发光、法线与遮蔽贴图从相对路径、data URI 或 buffer view 读取。
- 每张贴图可单独选择 `TEXCOORD_0` 或 `TEXCOORD_1`。支持最近邻和双线性，以及重复、镜像和边缘钳制。色彩贴图按 sRGB 解码，遮蔽取 R，粗糙度取 G，金属度取 B。按屏幕覆盖范围选取 mip 层级。
- [KHR_texture_transform](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_texture_transform/README.md) 按缩放、旋转、偏移顺序应用。扩展里的 `texCoord` 优先。法线贴图以变换后的坐标计算切线，支持负缩放。遇到贴图使用的 UV 集不存在时，导入会失败。
- [alphaMode](https://github.com/KhronosGroup/glTF/blob/main/specification/2.0/Specification.adoc#alpha-coverage) 支持 `OPAQUE`、`MASK` 和 `BLEND`。遮罩将基础色纹理的 A 乘以 `baseColorFactor[3]`，小于 `alphaCutoff` 的区域不遮挡视线和阴影射线。默认阈值为 0.5。没有基础色贴图时只用因子。叶片和镂空织物可用此模式。
- `BLEND` 使用基础色 Alpha 与纹理 Alpha 的乘积。CPU 和 Vulkan 沿主射线从近到远在线性光下叠加，最多穿过 16 个半透明表面，随后将下一层当作不透明背景。完全透明的片元会被跳过。深度、法线和对象 ID 取第一个可见表面。完整路径追踪的次级射线按覆盖率采样，阴影沿光线累积透过率。反射探针和屏幕空间后处理使用最近的可见表面。
- 对 glTF 模型实体，可用 `opacity_map` 指向关卡目录下的独立遮罩。`opacity_material=0` 选择 glTF 的第一个材质，其他材质依次递增。保留模型自己的遮罩阈值或混合模式，原本不透明的材质自动启用遮罩。独立图片的红色通道按线性数据采样，和底色纹理共享 UV。多个实例可选不同的遮罩。
- Bid 代码可在底色图加载后调用 `scene.opacity_map(material,path)`。纹理图集保留共用底图，另存一份带遮罩的图像和 mip 链，其他材质不受影响。
- Bid 代码可用 `scene.alpha(material,"blend",0.6,0.5)`，最后一项是遮罩阈值。透明薄片可用单层平面。封闭几何会同时显示前后表面。[折射玻璃](live-rays.md#折射玻璃)可使用 `transmission` 和 `ior`。Web 和桌面轻量版也会保留这两个参数。
- 轻量播放器按三角形中心深度从远到近绘制透明面，在显示颜色空间预乘混合。透明面测试已有深度，不写入深度。阴影贴图按透明度抖动。互相穿插的大三角形、穿过水面的透明物体、透明面与粒子相交时可能出现排序差异，可将面片细分。
- [snapshot](detail.md) 导出这些贴图、UV、遮罩、混合透明度和变换。可参考[双层遮罩回归测试](../tests/cli/cutout.py)检查再导入后的颜色、可见面和深度。
- 支持蒙皮、每顶点最多八个关节权重、形变目标和动画通道，包含 STEP、LINEAR 和 CUBICSPLINE。直接打开带动画的模型时默认播放第一段动作。
- 暂不支持第三套及以上的 UV 和 Draco 编码的几何。请使用可信的本地资源。

TML 材质也可以引用[按距离分层加载的 TVT 贴图](mip-streaming.md)。

## 压缩 glTF 数据

完整客户端、Linux 轻量版、Windows 和 Web 可以直接读取 [EXT_meshopt_compression](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Vendor/EXT_meshopt_compression) 和 [KHR_meshopt_compression](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_meshopt_compression)。支持 ATTRIBUTES、TRIANGLES、INDICES 三种流和 OCTAHEDRAL、QUATERNION、EXPONENTIAL 后处理。KHR 还支持 COLOR 解码。解码器处理缓冲视图，材质和动画仍按现有导入器的能力读取。使用 [meshoptimizer 1.3](https://github.com/zeux/meshoptimizer/releases/tag/v1.3)。

```sh
tenon meshpack samples/library/characters/Courier_L2.glb -o build/Courier.glb
tenon motion build/Courier.glb --check samples/timelines/Courier.tnam
tenon meshpack samples/library/characters/Courier_L2.glb --extension ext -o build/Courier-v0.glb
```

打包器接受一个不超过 256 MiB 的自包含 GLB，默认输出 KHR，也能显式选 EXT。它保留原有顶点与索引顺序，逐段解码比对后再用引擎重开输出。已存在的文件不会被覆盖。图像、稀疏覆盖数据和无法确定步长的数据保留原样。输出没有未压缩的备用几何，其他查看器也需支持选定扩展。小模型的元数据开销可能比压缩收益更大。

载入时先验证段落范围、模式、步长和解码大小，整个文件内需要展开的视图总计最多 256 MiB。展开后按真实索引检查顶点范围。压缩可以减少存储和传输，解码后的工作集仍占内存。要限制可见几何和显存使用量，静态模型另可用[虚拟网格](virtual-mesh.md)。
