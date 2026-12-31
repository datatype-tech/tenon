# 山道、模型细节与地形分页

要从高度图和笔刷制作可行走的地形，请看[雕刻地形与海岛试玩](landscape.md)。本文继续介绍显示分页与接缝。

[山道关卡](../samples/ridge/stage.bid)将骨骼角色、同一模型的多个实例、道路、松林、灯光和按需采样的山地放进一个场景。以下命令在源码根目录运行，安装包中把 `./build/bin/` 改为 `./bin/`。

```sh
./build/bin/tenon --scene ridge --backend cpu --width 384 --height 216 --spp 1 --ssaa 2 \
  --bounces 0 --clip Salute --time 0.85 --lod 1 --weather sunset -o build/ridge.png
./build/bin/tenon --scene ridge --backend cpu --width 256 --height 144 --spp 1 \
  --bounces 0 --clip Guard --weather storm --wind 12 --detail-px 0.75 --frames 6 \
  --fps 24 --orbit 0.08 --sequence build/ridge -o build/storm.png
```

使用 `--weather clear`、`sunset`、`cloudy`、`rain`、`storm`、`snow` 或 `fog` 改变天气。`auto` 取场景的 `climate` 字段，`off` 关闭天气效果。`--wind` 为风速，范围是 0 至 85 米每秒。`scene.fog_start` 是天气雾开始计算的距离。山道将它设为 12.5，让前景人物与灯笼保持清晰。独立的月夜大气效果由 `scene.atmosphere` 控制。

## 选择细节

| 参数 | 影响范围 | 示例 |
| --- | --- | --- |
| `--lod` | 从内置库选择初始 GLB 文件 | `0`、`1`、`2` 或 `auto` |
| `--detail-px` | 按当前相机、内部画高和实例变换选择网格簇 | `0` 保留源模型，正数至 64 允许简化 |
| `--render-scale` | 超分之前生成图像的尺寸 | `0.5` 把每边的渲染尺寸减半 |

`--detail-px` 以内部像素为单位，是选择精度的阈值。它不能保证所有表面的最终误差都低于该值。增大阈值通常会减少三角形。开放边缘、UV 接缝、细小零件和参与变形的部件可能保留全部几何。地形使用独立的页预算和初始阈值，正数 `--detail-px` 可覆盖地形阈值。

```sh
./build/bin/tenon --scene builtin:Gate --lod 0 --detail-px 1.5 \
  --width 134 --height 80 --spp 1 --bounces 0 -o build/gate.png
./build/bin/tenon snapshot build/pose --scene ridge --clip Salute --time 0.85 --lod 1
./build/bin/tenon --scene build/pose/scene.gltf --width 192 --height 108 --spp 1 -o build/pose.png
```

`snapshot` 将采样时刻的几何体烘焙到 glTF 2.0，输出目录必须尚不存在。输出不包含原始骨架动作、粒子模拟、天气、体积效果或游戏逻辑。需要继续编辑时请保留原始 Bid 文件和资源。

## Bid 网格处理

1. [层次结构](../engine/render/clusters/hierarchy.bid)沿最长轴划分，每个叶节点最多 96 个三角形。父节点记录简化几何、包围球和累积误差。
2. [边折叠](../engine/render/clusters/reduce.bid)检查相邻面、拓扑、法线与纹理方向，选择已有顶点作为保留端点。变形顶点使相关网格重新评估。
3. [视图选择](../engine/render/clusters/select.bid)对透视和正交镜头分别计算投影误差。视野外物体保留简化几何，供阴影、反射和间接光查询使用。
4. [三角形提交](../engine/render/clusters/stream.bid)对选中的顶点应用当前和上一帧变换。CPU 与两个 Vulkan 后端使用同一批结果。

## 离线构建静态模型分页

普通模型可以在内存中选择层级。大型静态模型还可以预先烘焙成 [TVG 分页网格](virtual-mesh.md)，限制每帧读入的页数和解码后的常驻字节数。模型细化时，摄像机、阴影和反射使用同一组几何。

```sh
./build/bin/tenon cluster samples/meridian/assets/marble_bust_01/marble_bust_01.gltf -o build/Marble.tvg
./build/bin/tenon render --scene build/Marble.tvg --width 512 --height 384 --spp 4 -o build/Marble.png
```

## 创建高度场

高度场的 `sample(x,z)` 返回局部空间中的高度和三维法线。下例展示场景构造时所需的调用。在工程树内可直接参考 [山地函数](../samples/ridge/field.bid) 和 [渲染测试](../tests/bid/terrain.bid)。

```bid
var Hills() => {
    var sample(x,z) => {
        const m=import("std.math");
        return [m.cos(0.2*x)+m.sin(0.3*z),0.2*m.sin(0.2*x),1.0,-0.3*m.cos(0.3*z)];
    }
}

var attach(scene,material) => {
    const zero=[0.0,0.0,0.0];
    const id=scene.add("Hills",0,"terrain",material,zero,zero,[1.0,1.0,1.0]);
    return scene.terrain.attach(id,Hills(),256.0,8192,-2.0,2.0,100,1.0);
}
```

`attach` 的参数依次为实体、采样源、边长、每边单元数、最小高度、最大高度、最多驻留页数和像素阈值。每个场景可挂载最多 16 个高度场。每边单元数为 8 到 1,048,576 的二次幂。每个实体独立保存采样源、变换、材质、局部坐标、分辨率和页缓存。默认保留各自的边界。相邻地形可显式[连接整条边](#连接相邻地形)。

重复使用同一个实体编号会替换这一块的配置。下例假定两个实体已经用 `scene.add(...,"terrain",...)` 建好。

```bid
if (!scene.terrain.budget(180)) return false;
if (!scene.terrain.attach(west,Hills(),256.0,8192,-2.0,2.0,160,1.0)) return false;
if (!scene.terrain.attach(east,Hills(),128.0,4096,-2.0,2.0,120,1.0)) return false;
```

- 每块的页预算和场景总预算均可在 1 到 2048 之间选择，场景总预算默认 2048。整帧剩余三角形也会限制可用页数。先给每个可见实体留一个根页，再按剩余请求比例分配。连根页都放不下时本帧提交失败，避免无提示地漏画后加入的实体。
- `scene.terrain.count()` 返回绑定数量。`scene.terrain.invalidate_one(id)` 仅清除一个高度源的采样缓存。`scene.terrain.detach(id)` 解除绑定，保留世界实体。隐藏或解除绑定的地形在下一次场景提交时释放页缓存，再次显示时重新加载。销毁实体时请同时解除绑定，以便复用槽位。
- `scene.terrain.metric(frame,id,key)` 读取当前帧中该实体的统计。0 到 7 分别表示源三角形数、当前页、驻留页、命中页、新加载页、换出页、实际三角形和缝合边数。8 是从相邻实体借入的顶点数量，9 是本帧已连接的边数。无可用数据时返回 -1。`terrain.report(frame)` 和 `native.terrain.metric(frame,key)` 汇总所有可见实体的原有 0 至 7 项。

[分块](../engine/render/land/cut.bid)以视图为依据，保证相邻地块的步长最多相差一倍。每页包含 9 × 9 个顶点，覆盖 8 × 8 个单元。粗网格边界从相邻的细网格读取同一个中点、法线和 UV，[缝合](../engine/render/land/stitch.bid)后生成三角形。缓存只请求缺失的页。修改采样源之后调用 `scene.terrain.invalidate()`，以免读到先前的高度。地形分页处理渲染几何，碰撞形状需单独在物理世界中建立。

## 连接相邻地形

将两块完整的水平边连接时，先给各自的实体调用 `attach`。例如两个边长都是 8 的地形，中心分别在 (-4,0,0) 和 (4,0,0)，可以按下面的方式接上各自的高度源。`West` 和 `East` 的采样坐标都是局部坐标，两者要在边界给出相同世界位置。可以用同一个连续函数分别采样 `x-4` 和 `x+4`。

```bid
if (!scene.terrain.attach(west,West(),8.0,8,-1.0,1.0,1,0.05)) return false;
if (!scene.terrain.attach(east,East(),8.0,64,-1.0,1.0,64,0.05)) return false;
if (!scene.terrain.connect(west,east,"x")) return false;
```

- `"x"` 连接第一块的局部 +X 边与第二块的 −X 边，沿 Z 增大方向对应。`"z"` 连接 +Z 与 −Z 边，沿 X 增大方向对应。可以整体旋转、平移和缩放。`connect` 连接一对整边。用 `connect_span` 可连接部分边、反向边或沿长边排列的多条短边。
- 连接时注册实体关系。绘制时引擎按两侧最终选出的页合并边界顶点，在粗的一侧补三角形，沿用各自的材质和 UV。共同顶点和多块地形交汇的角点使用较小槽位的世界位置、法线与上一帧位置。源缓存不变。已连接的地形每页预留最多 256 个三角形，包含向另一侧提供的边界细节。
- 边界两侧都采样到的位置要吻合。世界坐标各分量允许的偏差是`2e-6 × max(1, 端点最大轴向跨度)`。共有采样点错位时，本帧提交失败并打印实体编号，检查变换和采样函数。独立的地形仍可保留断崖、高低差或重叠关系。
- `scene.terrain.disconnect(west,east)` 解除连接。隐藏一端会暂停缝合，再次显示后自动恢复。`detach` 清除与该实体相关的连接，复用槽位也不会继承旧关系。

[斜视测试](../tests/bid/joins.bid)先确认独立网格的裂缝能透出背景，再验证 8 比 1 的边界会插入 56 个顶点并封闭裂缝。还覆盖四块地形的共同角点、摄像机移动、页预算变动、局部失效、隐藏和错位恢复。跨端用例对比 192 × 120 的实际输出，并检查距原点约 27 公里的旋转地形。

### 一条长边连接多条短边

下例西侧地形边长 8，中心为 (−4,0,0)。东北和东南地形边长都是 4，中心分别为 (2,0,−2) 和 (2,0,2)。各自完成 `attach` 后建立三条连接。

```bid
if (!scene.terrain.connect_span(west,ne,"x",0.0,0.5,0.0,1.0)) return false;
if (!scene.terrain.connect_span(west,se,"x",0.5,1.0,0.0,1.0)) return false;
if (!scene.terrain.connect(ne,se,"z")) return false;
```

最后四个参数是第一条边的起止位置和第二条边的起止位置。沿局部坐标从负端到正端，用 0 至 1 表示。交换某一侧的起止位置可反向连接。端点必须落在 1/8 的整数倍，跨度可以是 1/8 至 8/8 中任意一个非零档位。这些端点在最粗精度下也都有实际顶点。每对实体可注册一条连接，同侧的不同区段可以共享端点，内部不能重叠。

公共交点在所有相关边上共享位置、法线与运动历史，各面的 UV 单独计算。可用 `metric(frame,id,8)` 观察补入的顶点数，索引 9 为当前活动连接数。隐藏或解除一个短边的连接后，其他区段仍按原规则工作。示例见[三块地形接缝测试](../tests/bid/terrain_spans.bid)。

如果同一条边要分成 3 米和 5 米，可用 `0.375` 代替两处 `0.5`，将相邻地块的世界坐标和采样函数也移到对应位置。两边有 3 个与 16 个单元时，会分别补 15 个和 2 个顶点。每个原始采样点都保留，公用顶点只计一次。反向的 5/8 接缝同样适用。

实现中用整数定位边界。最密的地形相邻两点之间保留 840 个刻度，能整除 1 至 8 的全部分母。坐标相乘用 64 位中间值，最后再换算成本地 UV。可用[双向接缝测试](../tests/native/land_span.c)复核偏移、朝向、顶点数与上帧位置。

## 跨平台检查细节

`game-live` 与 `game.exe` 使用 `--detail-px 2.25`，网页在查询参数中添加 `detail-px=2.25`。它们和完整 Linux 版共用 Bid 的模型簇选择和地形分块。轻量播放器用选中的三角形构建光追加速结构，并缓存重复访问的高度页。用 `tenon.native.terrain.metric` 读取命中与重载计数，`tenon.native.mesh.metric` 提供模型三角形计数。

[测试场景](../tests/portable/terrain.bid)把一个 8192 × 8192 单元的高度场限制在 100 页以内，并在下方挂载独立的单页地形。只使上层失效时下层仍命中缓存。摄像机不动时第二帧应全部命中。远距离移动、显式失效和提高简化阈值会依次触发替换、重载和减少驻留需求。测试中把背景设为红色，在 Linux、Windows 和浏览器中检查绿色地表是否出现透出背景的裂缝。虚拟高度场的 134,217,728 个三角形表示源分辨率，实际绘制量由当前分块决定。
