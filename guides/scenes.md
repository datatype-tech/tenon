# 创建场景

## 写一个 TML 关卡

将下面的内容保存为 `Desk.tnm`。顶层 `level` 名称必须与文件名一致，区分大小写。

```text
level Desk {
    entity View {
        type = camera;
        pos = 3, 2.5, 5;
        target = 0, 0.65, 0;
        fov = 34;
    }
    entity Table {
        type = plane;
        size = 9, 1, 9;
        color = 0.32, 0.18, 0.08;
        pattern = wood;
        tint = 0.65, 0.38, 0.19;
        entity Piece {
            type = bevel;
            pos = 0, 0.6, 0;
            size = 0.16, 1.2, 0.16;
            color = 0.08, 0.45, 0.49;
            metallic = 0.5;
            roughness = 0.22;
        }
    }
    entity Key {
        type = sun;
        direction = 0.5, -1, -0.4;
        color = 1, 0.83, 0.65;
        intensity = 3;
        angle = 4;
    }
}
```

```sh
./build/bin/tenon --backend cpu --scene Desk.tnm --spp 12 -o build/desk.png
```

完整示例见 [Lightbox.tnm](../samples/levels/Lightbox.tnm)。关卡加载有两步。`engine.tml.level.Level` 构造实体树，`engine.assets.level.LevelScene` 读取渲染属性，设置几何体、相机、灯光和天空。

- `Game` 为根。块名全局唯一，仅用英文字母、数字和下划线，首字符不能是数字。嵌套实体继承父级变换，示例中的 `Piece` 因此也受到桌面尺寸影响。
- 属性以分号结束，支持数字、布尔值、null、标识符、双引号字符串和一维数组。三维向量可用 `1, 2, 3` 或 `[1, 2, 3]`。支持 `//` 和 `#` 行注释。
- `pos` 进入局部平移，其他属性存入实体。`rot` 使用 XYZ 欧拉角度，`size` 是局部缩放。世界采用右手坐标、Y 朝上。未设置网格的普通实体可以用作组。
- `Level.edited(block,key,value)` 使用 `std.json` 的值替换一个已有属性，返回保留周围文字的源码。解析器跳过 `embed` 中的 `from`、`onto` 以及 `mount` 等指令，不执行脚本或挂载。

### 渲染属性

| 实体 | 属性 |
| --- | --- |
| 几何体 | `type` 或 `mesh` 取 box、cube、bevel、plane、triangle、sphere、torus、cylinder、ring |
| 曲面 | `segments` 为环向分段数，取 8 到 256 之间的 8 的倍数。球体和圆环面默认 64，圆柱和空心环默认 128。物体属性独立于共享材质。球体面数为 `n × (n - 2)`，远景可用 16 或 32，近景可尝试 96 至 128。Bid 中用 `scene.world.tessellate(id,n)` 修改，传 0 恢复默认 |
| 材质 | 线性 RGB `color`、`emission`。`metallic`、`roughness`、`transmission` 范围 0 到 1，折射率 `ior` 范围 1 到 4 |
| 介质 | `attenuation_color` 是光线经过 `attenuation_distance` 个世界单位后的线性 RGB 比例，范围 0 到 1。参考距离必须为正数，缺省关闭体吸收。见[玻璃参数](live-rays.md#折射玻璃) |
| 程序纹理 | `pattern` 取 none、tile、wood、stone，搭配 `scale`、`tint` 和 `amount` |
| 透明度 | `alpha=opaque`、`alpha=mask` 或 `alpha=blend`。单独指定 `opacity=0.6` 时采用混合，指定 `cutoff=0.5` 时默认采用遮罩。两个数值都在 0 到 1 之间。 |
| 贴图 | `albedo_map`、`metal_rough_map`、`emissive_map`、`normal_map`、`occlusion_map`，使用相对于关卡的图片路径 |
| 贴图强度 | 有 `normal_map` 时，`normal_scale` 范围 0 到 32。绑定 `occlusion_map` 后，`occlusion_strength` 范围 0 到 1。两项默认 1，0 消除该贴图效果 |
| 独立遮罩 | `opacity_map="leaf_mask.png"` 的红通道与原贴图透明度相乘。需要同尺寸的底色图。默认采用阈值 0.5 的遮罩。 |
| camera | `target`、`up`、`fov`、`ortho`、`focus`、`aperture`、`near`、`far`。显式目标用世界坐标，默认沿局部 -Z |
| sun | `direction`、`color`、`intensity`、`angle` |
| point / light | `pos`、`color`、`intensity`、`range`、`radius` |
| spot | 在点光源字段上增加 `direction`、`inner`、`outer`，锥角单位为度 |
| rect | `pos`、`direction`、`width`、`height`、`color`、`intensity`、`range`。单面矩形光源。强度表示整块面板的光强，面积影响高光与半影范围 |
| sky | `zenith`、`horizon`、`ground` 三个线性 RGB 颜色，`climate`、`fog_start`、`fog_color` 调节天气和雾 |

法线强度控制切线空间的水平和垂直偏移。调低到 0.2 可减小湿地面倒影的破碎程度，粗糙度独立控制反射波瓣。环境遮蔽强度控制从白色到贴图红通道的混合量。两个参数可用于 TML、共享材质和 `.material.json`，也能在 IDE 材质面板选择贴图后调整。每个材质保存自己的系数，和 glTF 一样以 1/1024 为步长。

在 `sky` 中用 `climate=clear` 开启空气散射，`fog_start` 以米为单位，默认 2.6，范围 0 到 1 亿。可选的 `fog_color` 为线性 RGB，每通道 0 到 1，覆盖天气的雾色和地平线薄霭。相机 `fog` 决定浓度，命令行 `--weather` 可覆盖关卡预设。天气还支持 `sunset`、`cloudy`、`rain`、`storm`、`snow` 和 `fog`，默认 `off`。

点光与聚光灯支持 `scattering`，取值 0 到 64，默认 0。编辑器的“体积散射”可以调节光束的可见度。灯的 `range` 与锥角决定覆盖范围。使用实时画质时，先在少量局部灯上启用，再评估雾中遮挡的采样成本。

每个关卡至多一个相机和一片天空，需有可见几何体。几何体、相机、灯光继承父实体的位姿。显式指定的相机 `target` 和 `up` 使用世界空间。使用 Bid 手动控制已绑定的相机时，可设置 `scene.camera.entity=-1` 解除绑定。

### 复用材质和相机调色

```text
level Clock {
    entity Brass { type=material; color=0.68,0.38,0.12; metallic=0.93; roughness=0.25; }
    entity Rim { type=ring; size=2,0.08,2; material=Brass; }
    entity Pin { type=cylinder; size=0.06,0.21,0.06; material=Brass; }
    entity Lens { type=camera; pos=0,3,1.6; target=0,0,0; exposure=0.2; vignette=0.3; }
}
```

在几何体之前用 `type=material` 声明材质，后面可以直接通过实体名引用。引用者共享一个材质槽和全部贴图，改动材质会影响每个引用者。需要不同参数时创建另一份材质。定义本身没有几何体，不能继承其他材质。glTF 实例仍从文件中读取自己的材质。

相机接受 `exposure`、`contrast`、`saturation`、`temperature`、`vignette`、`bloom`、`hour` 和 `fog`。天气参数需配合相应天气。时间线和命令行可覆盖同名调色通道。相机 `exposure` 在调色阶段作用于线性画面，包括 PFM。命令行 `--exposure` 是独立的显示补偿。

可以用 `entity Brass { type=material; material_file="finishes/Gold.material.json"; }` 引入[多个关卡共用的材质文件](surfaces.md#在多个关卡间共享材质)。

## 在关卡里摆放多个模型

[Courtyard.tnm](../samples/levels/Courtyard.tnm) 使用三个不同的父实体摆放同一盏[八角灯笼](../samples/models/Lantern.gltf)。在关卡中加入模型的最小写法如下。

```text
entity Lantern {
    type = model;
    src = "../models/Lantern.gltf";
    pos = 0, 0.386, 0;
}
```

`src` 相对于关卡文件所在目录解析。模型内部引用的纹理与缓冲区相对于模型文件解析。相同路径的静态模型共享几何、材质和纹理，拥有独立的实体、变换和渲染 ID。导入的子节点以实例名为前缀，例如 `Lantern_Screen`。关卡中使用模型时，相机和灯光由关卡提供。

```sh
./build/bin/tenon --backend cpu --scene samples/levels/Courtyard.tnm \
  --width 640 --height 360 --spp 16 -o build/courtyard.png
```

给模型实例设置 `material=Brass;` 会覆盖所有导入部件的材质。再加 `material_slot=3;` 则只覆盖使用 glTF 第 3 号材质的部件，槽号从 0 开始。必须提前声明共享材质，填入模型实际使用的槽。删除这两个字段即可恢复原材质。其他实例仍共享原始模型，TML 中手写的子实体保持不变。见[模型材质覆盖](surfaces.md#覆盖模型材质)。

## 内置模型和动画实例

```sh
./build/bin/tenon --list-models
./build/bin/tenon --scene builtin:Courier --lod 0 --list-clips
./build/bin/tenon --scene builtin:Courier --clip Run --time 0.3 --lod 1 --width 256 --height 192 -o build/run.png
./build/bin/tenon --scene samples/levels/MoonGate.tnm --clip Courier/Salute --time 1.2 \
  --width 320 --height 180 --spp 2 -o build/salute.png
```

模型库提供 Courier、Sentry、Beacon、Gate、Bridge、Watchtower、Crate 和 Lantern。每种模型有三级 GLB，0 最精细，2 成本最低。单独查看内置模型时，`--lod auto` 按输出尺寸选择。游戏会考虑角色在画面中的占比。`engine.assets.library.detail(pixels,previous)` 可根据投影高度和前一个级别设置切换余量，避免在阈值附近反复切换。

在同一个关卡中加入下面两个实体，即可让两个角色独立播放。每个实体有自己的骨骼姿态、变形权重和上次提交的顶点。同一文件仍可共享材质和贴图。

```text
entity Scout {
    type=model; src="builtin:Courier"; lod=1;
    pos=-1,0,0; clip=Walk; speed=1.0; loop=true;
}
entity Guard {
    type=model; src="builtin:Courier"; lod=1;
    pos=1,0,0; clip=Guard; speed=-1.0; offset=0.5; loop=true;
}
```

- `lod` 字段只对内置模型有效，在关卡内省略时为 0。外部路径直接选用对应文件。
- `clip` 使用模型中的动作名。省略时按静态实例加载。仅指定动作后可以设置 `speed`（−100 到 100）、起始偏移 `offset`（秒）和布尔值 `loop`。负值速度倒放。
- `--list-clips` 列出可用的角色和动作，`--clip Guard/Idle` 只覆盖指定角色。`--clip bind` 使用绑定姿态。`--time` 设置开始时间，`--once` 在末尾停住。
- [MoonGate.tnm](../samples/levels/MoonGate.tnm) 是带角色、灯笼、逆光与反射地面的完整示例。由 Bid 驱动的多镜头表演见[声音与动画](audio-animation.md)。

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

## 在 Bid 中捕获一帧

可把下面的示例放在项目根目录的独立文件里，用 `bid run --root . --link build/lib/libtenon_native.so example.bid` 执行。

```bid
private var rt=import("native.render");

var main() => {
    const frame=rt.create(0,-1);
    if (frame<=0) return 1;
    var scene=import("engine.render.scene").Scene();
    var capture=import("engine.render.capture").Capture();
    const zero=[0.0,0.0,0.0];
    const mat=scene.material([0.72,0.23,0.06],0.5,0.18);
    const piece=scene.add("Piece",0,"sphere",mat,[0.0,1.0,0.0],zero,[2.0,2.0,2.0]);
    scene.sun([0.4,-1.0,-0.7],[4.0,3.6,3.2],3.0);
    const ok=piece>0 && capture.render(frame,scene) && capture.save(frame,"build/piece.png",0);
    capture.stage.close();
    scene.release();
    rt.destroy(frame);
    return ok ? 0 : 1;
}
```

`rt.create` 的第一个参数为 0（CPU）、1（Vulkan KHR）、2（仅硬件 KHR）、3（Vulkan Compute）或 4（仅硬件 Compute），第二个参数 -1 表示自动选择设备。`scene.release()` 释放场景持有的纹理资源，`rt.destroy(frame)` 释放渲染上下文。使用 `engine.core.node_path.NodePath("$Piece")` 获取可重复解析的实体引用。
