# 物理资产、关节和角色倒地

静态地形的碰撞、散布代理与水线设置见[海岛试玩](landscape.md)。动态和运动学刚体过分区边界时，可[保留位姿、线速度和角速度](region-motion.md)。

在项目编辑器中新建「物理资产」，从摆锤、布娃娃或空白平台开始。工程中的 `assets/**/*.physics.json` 会同时出现在文件树、资源管理器和命令面板。要查看带蒙皮的角色，先创建排练场。

```sh
tenon init Studio --template motion
tenon editor Studio
```

1. 打开 `assets/Courier.physics.json`。左侧列出 16 个刚体和 14 个关节，其中地板为静态，15 个碰撞体绑定到角色骨骼。
2. 选中 `Chest`，点「冲量」试投。冲量作用于质心，单位为牛·秒。选择「回到模拟起点」会清除试投。视角、临时冲量和求解器选择留在本地。
3. 拖动时间轴。选择关节可查看力的曲线、限位和断开时间。曲线峰值取自已采集的帧，断裂判定在每个 1/120 秒的物理步执行。
4. 点「蒙皮」查看此帧在实际角色上的效果。选择基础动画，调节物理权重，点击「同步到时间轴」回到碰撞体视图。渲染过程中取消和切换标签会放弃过期结果。
5. 运行游戏。按 K 或同时按住敬礼并按跳跃，角色从当前动画姿势倒地。再次触发可提前恢复。自动演示在第 226 个游戏步触发，动画检查点 `physics` 显示物理权重。

## 在视口里编辑

- 单击实体或树节点选中，双击刚体居中。拖动空白区域旋转，按住 Shift 拖动或使用右键平移，滚轮缩放。「全景视图」包含地板。竖屏初次取景优先显示角色。
- 在起点拖动刚体中心或关节锚点。按住 Alt 沿观察方向移动，按 Ctrl 或 Command 吸附到 5 厘米。取消拖动会还原原稿。移动刚体时关节的资产坐标保持不变。
- 在「模拟与模型设置」指定 glTF 模型。用「读取骨架」在起点显示骨骼，从检查器选取唯一名称。用「沿骨骼生成」为单个骨段或整条子树创建胶囊。分支取最长的子段，末端没有出边时需要手动添加碰撞体。已有绑定会保留。新刚体会与最近已绑定的祖先创建摆动与扭转关节。
- 生成器用胶囊体积与每立方米 985 千克估算质量。商用角色需要根据模型调整碰撞体、关节轴向、限位和质量分布。排练场提供手工校准的四肢、躯干、手脚与头部。
- 修改刚体名会同步关节端点。删除有关联的刚体前会显示受影响的关节数。每次完整编辑可独立撤销，也可在源码与视图间切换。保存前的内容仅用于编辑器预览。

## 文件约定

```json
{
  "version": 1,
  "duration": 3,
  "gravity": [0, -9.81, 0],
  "bodies": [
    {"id": "Beam", "mode": "static", "position": [0, 2, 0], "size": [2, 0.1, 0.3]},
    {"id": "Bob", "shape": "sphere", "radius": 0.22, "mass": 2, "position": [0, 1, 0]}
  ],
  "joints": [
    {"id": "Hinge", "type": "hinge", "a": "Beam", "b": "Bob",
     "pivot": [0, 2, 0], "axis": [0, 0, 1], "min": -65, "max": 65,
     "drive": {"mode": "position", "target": 25, "frequency": 3, "damping": 0.8, "limit": 24}}
  ]
}
```

文件上限 1 MiB，时长 1/120 至 30 秒，默认 4 秒。每份资产有 1 至 128 个刚体、0 至 256 个关节。`model` 可选，填写相对于该文件、位于 `assets` 内的 `.glb` 或 `.gltf`。模型只用于引用与骨骼验证，游戏需要显式加载模型。刚体和关节各自有唯一名称，最长 128 字节。

刚体使用米、千克和秒。`box` 的 `size` 是全长，`sphere` 使用 `radius`，`capsule` 沿局部 Y 轴，`length` 只含柱段。初始 `position`、`rotation`、`velocity`、`angular` 默认全零。文件的旋转按 XYZ 顺序使用度，角速度使用度/秒。`mode` 可选 `static`、`dynamic` 或 `kinematic`。默认动态，质量 1 千克，`friction` 为 0.63，`bounce` 为 0.12。`bone` 与导入的节点名一一对应。

每个关节必须连接不同的 `a` 和 `b`，其中至少一个是动态刚体。`pivot`、`other` 和 `axis` 以资产空间表达，挂载时乘以实例变换。默认关闭该对刚体间的碰撞，包括连续检测。`collide` 为真时保留碰撞。`breakForce` 使用牛顿，为零时不断开。

| 类型 | 约束与坐标 |
| --- | --- |
| `ball` | 限制锚点分离，自由转动 |
| `weld` | 固定相对姿态与锚点 |
| `hinge` | 绕轴转动，`min` 与 `max` 为相对于初姿的角度 |
| `slider` | 沿轴滑动，`min` 与 `max` 为相对于起点的米数 |
| `distance` | 从 `pivot` 到 `other` 的距离，支持固定长度或范围 |
| `swing` | `cone` 为圆锥半角，`min` 与 `max` 限制扭转 |

滑轨和铰链支持 `drive`。`velocity` 模式用 `target` 指定米/秒或度/秒，`position` 模式用米或度指定目标并可设置 `frequency`（Hz）与 `damping`（阻尼比）。`limit` 是力或扭矩上限。角度或行程范围需包含初始零位。滑轨与铰链的上下限不能相等。

## 从命令行复核

```sh
tenon physics samples/library/physics/Gantry.physics.json --frames 121 --impulse Load 2 0 0 --json
tenon physics Studio/assets/Courier.physics.json --backend jolt --check-model Studio/assets/Courier.glb
tenon preflight Studio --json
tenon assets Studio --strict
```

默认使用 `shared` 求解器。完整 Linux 构建可选 `jolt`。`--time` 指定终点，默认文件时长。`--frames` 接受 1 至 181，单帧只输出终点，多帧包含两端，数量不会超过可用物理步数加一。`--check-model` 在指定模型上绑定、模拟并提交蒙皮，严格资产审查也会检查模型引用和骨骼。

`--json` 返回版本、后端编号和 `frames`。每帧记录 `tick`，`bodies` 按文件顺序每项 7 个数，依次为位置 XYZ 和四元数 XYZW。`joints` 每项 4 个数，依次为约束坐标、扭转角、反力和断裂步。未断开时断裂步为 −1。**数值接口与采样输出使用弧度**。编辑器对稀疏采样的位置和朝向做显示插值，断裂事件仍取精确步号。

## 接入游戏

```bid
private var physics=import("tenon.engine.physics.world");
private var asset=import("tenon.engine.physics.assembly").Assembly();
private var space=physics.Space();

var begin(text) => {
    if (!space.open_shared([0.0,-9.81,0.0])) return false;
    const root=import("tenon.engine.core.math3").identity();
    if (asset.attach(space,text,root)) return true;
    space.close();
    return false;
}
var step(tick) => space.advance(1.0/120.0,1) && asset.sample(space,tick);
var finish() => { asset.clear(space); space.close(); }
```

`attach` 使用现有世界的重力。它接受无缩放、右手系的刚性变换。失败时释放已创建的刚体和关节。按 `asset.bodies.body("Bob")` 与 `asset.joints.joint("Hinge")` 查找句柄。每步调用 `sample` 收集反力并移除断开的关节。结束时先清理资产再关闭世界。简短试验可用 `Trial.open`、`advance` 和 `close`。

在同一世界使用 `Puppet.bind_rest(space,asset,rig)` 按导入姿势绑定，或用 `bind` 把当前动画帧当参考姿势。先求动画，再用 `align` 对齐可运动的碰撞体。后续每步先用 `follow(space,dt)` 给运动学刚体写速度，推进物理世界，调用 `apply(space,weight)` 混合局部骨骼变换，最后 `rig.commit(scene)`。权重 0 保留动画，1 采用动态刚体结果。骨骼及其父链需要可编辑的 TRS 和正的均匀缩放，表情和无关节点保留。

[排练场](../templates/motion/game.bid)使用独立的 `Ragdoll`，演示临时倒地和恢复。它只与文件内的物体碰撞。恢复采用平滑权重混合，没有按接触面选择起身动作。游戏需要与场景中的其他物体交互时，应使用共享世界中的 `Assembly` 和 `Puppet`。

## 与 UE5 的工作流对照

Epic 的 [Physics Asset Editor](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-asset-editor-in-unreal-engine)覆盖骨骼上的碰撞体和约束制作。[Physics Constraint Reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-constraint-reference-in-unreal-engine)还列出按轴配置、投影、驱动与断裂等参数。Tenon 支持上述六类约束和骨骼双向驱动。单骨骼多个碰撞形状、凸包分解、独立双轴椭圆锥、扭矩断裂和按部位切换物理配置仍需扩展。不同求解器的接触和休眠会有差异，跨端回放请固定使用同一求解器与步长。
