# 角色动作、约束与重定向

给排练场的快递员加一个伸手动作。模型和动画仍来自 glTF，控制文件只记录约束、关键帧和通道映射。示例使用 [Courier.rig.json](../templates/motion/Courier.rig.json) 和 [game.bid](../templates/motion/game.bid)。

```sh
tenon init Rehearsal --template motion
tenon editor Rehearsal
```

## 让左手到达目标

1. 打开 `assets/Courier.rig.json`，选择基础动画 Idle。也可以在模型预览里点「打开骨骼控制」，为同名模型新建一份空控制文件。
2. 选中 Reach，把权重从 0 调到 1。把时间拖到 0.4 秒，移动左手目标点。这会在相邻关键帧之间插入一个新点。拖动弯曲参考点可以改变肘部朝向。
3. 按住 Shift 拖动改变深度，Ctrl 或 Command 吸附到网格。拖空白处旋转，中键或 Alt 拖动平移，滚轮缩放。可在骨架树搜索关节，也可以关闭骨架叠加检查蒙皮。
4. 在时间轴播放和暂停，选择菱形跳转。拖动一次产生一条可撤销的修改。把 Smile 权重调到 0.9 查看表情。保存并按 F5 试玩，确认角色走动时也能触及目标。

播放预览按每次求解 1/15 秒推进，渲染忙时等待上一次完成。暂停后用较高分辨率重绘。窗口中的基础动画仅用于试姿势，游戏的基础动作由[动画状态机](motion.md)决定。

## 控制文件

```json
{
  "version": 1,
  "model": "Courier.glb",
  "loop": true,
  "controls": [
    {"type":"ik","name":"Reach","bone":"ArmL","tip":"HandL",
     "pole":[0.95,0.7,-0.25],"weight":1,
     "keys":[
       {"time":0,"target":[0.43,1.4,0.35]},
       {"time":0.8,"target":[0.55,1.62,0.18],"ease":"smooth"},
       {"time":1.6,"target":[0.43,1.4,0.35],"ease":"smooth"}
     ]},
    {"type":"shape","name":"Smile","shape":"Smile","value":0.7}
  ]
}
```

普通控制按数组顺序叠加，后面的控制读取前面求出的姿势。用模型坐标填写目标和弯曲参考点。节点名必须能唯一定位骨骼。控制名在同一文件内唯一，最长 128 字节。

| 类型 | 参数 | 作用 |
| --- | --- | --- |
| `ik` | `bone`、`tip`、`target`、`pole` | 解析双骨 IK。末节点是起点的孙节点 |
| `chain` | 同上 | FABRIK 解 1 到 31 段的连续链。超出范围时沿目标方向伸展 |
| `pin` | `bone`、`target`，可选 `pole`、`lock` | 1 到 8 个目标共享同一组关节和求解设置 |
| `look` | `bone`、`target`、`yaw`、`pitch` | 注视目标。默认左右 70 度，上下 45 度 |
| `turn` | `bone`、`target` | 在局部坐标系追加 X、Y、Z 角，单位为度 |
| `shape` | `shape`、`value` | 混合所有同名表情目标。值从 −2 到 2 |

- `keys` 代替静态目标。每帧写入 `time` 和 `target`，表情用 `value`。首帧为 0，按秒严格递增，最晚 86400 秒。末帧决定该轨长度，文件的 `loop` 按最长控制轨循环。
- `ease` 作用于到达该帧的区间，可取 `step`、`linear`、`smooth`、`cubic`。默认线性。控制权重和插值后的帧权重相乘，两者均在 0 到 1 之间，省略时为 1。
- 每个控制文件最多 1 MiB，可放 128 项，每项最多 1024 帧，所有轨共用 65536 帧上限。求解前要烘焙链上的缩放，避免零长度骨骼、固定矩阵节点和奇异变换。

## 同时控制双手和双脚

打开 [Balance.rig.json](../templates/motion/Balance.rig.json)，选择绑定姿势，跳到 0.9 秒。把两只手同时举高，观察双脚的方形目标。左上角显示迭代次数、最大误差和求解根位移。把「位移上限」调为零，或拖动一只手到够不到的位置，再对照误差。弯曲参考点以菱形表示，拖动任一目标可以直接切换选择。

创建新动作时，选中手或脚，点击「添加控制」并选择「多目标 IK」。第一个目标要选求解根，其余目标共用它。目标使用当前姿势的模型坐标。要让一段动作只影响上身，可将求解根设在脊柱，移除下肢目标。切换根或更换目标会移除不再经过的关节限制，撤销可还原。普通控制先按顺序执行，最后一次联合求解所有 `pin`。

`body` 与 `controls` 同级，必须同时具有求解设置和至少一个目标。

| 字段 | 含义与范围 |
| --- | --- |
| `root` | 共同祖先的唯一名称。每条路径 1 到 31 段，共用最多 96 个关节 |
| `travel` | 求解根相对输入位置的最大移动半径，0 到 1000000，默认 0 |
| `pull` | 启用位移时的牵引强度，0 到 1，默认 0.2 |
| `iterations` | 最多迭代 1 到 64 次，默认 24 |
| `tolerance` | 误差在 0.0000001 到 1 之间，默认 0.0005，所有目标满足容差后提前结束 |
| `limits` | 路径上各关节的 `bone`、最大局部转角 `angle`（0 到 180 度）和 `stiffness`（0 到 1）。相对基础姿势限角，刚度 1 表示禁止修改该关节旋转 |

### 只让肘部朝一个方向弯曲

在「限制关节」中选取手臂路径上的肘关节，添加限制，然后在「自由度」中选 X、Y 或 Z 轴铰链。依模型的局部轴选择方向。以下约束允许肘部绕局部 X 轴转动 0 到 110 度，锁定另外两轴。

```json
{"bone":"ElbowL","angle":120,"stiffness":0.2,"min":[0,0,0],"max":[110,0,0]}
```

`min` 和 `max` 需成对提供，均为 X、Y、Z 三项，单位为度。下限范围为 −180 到 0，上限范围为 0 到 180。两个值都为 0 时锁定该轴。三个值表示相对输入姿势的局部旋转向量分量。求解器先限制每个分量，再把向量长度限制在 `angle` 内。选择「总转角」即可移除逐轴范围，保留刚度和转角限制。设置只限制 IK 对输入动作的修正，物理关节另见[物理资产](physics.md)。

每个 `pin` 的 `bone` 必须唯一。`pole` 指导不与其他目标共用的末两段先向指定一侧弯曲。`lock` 让末端尽可能保持基础姿势的朝向，受限角、刚度和权重影响。锁定点下面不能再挂其他目标。求解路径上要求正的均匀缩放，根的父级要可逆。位移和误差在求解根的父坐标系下测量。目标权重决定从原位置到指定位置的插值，权重为零的目标不参与求解。

运行时用 `controls.balance.passes`、`shift` 和 `peak` 读取结果。求解器用阻尼最小二乘和回溯步长，超出触及范围时会保留可用姿势。误差针对插值后的目标。脚部目标是模型坐标，角色在世界里前进时，要用角色逆变换把接触点转换后再更新 `target`。

## 换一套动作

在「选择重定向来源」中选取工程里的模型和动作。先查看同名自动映射，再在「编辑通道映射」中改名或停用某个通道。例如将下列字段加在 `controls` 同级，可让角色使用自身的 Walk，同时保留左手的基础局部姿势。

```json
{
  "transfer": {
    "model": "Courier.glb",
    "clip": "Walk",
    "loop": true,
    "weight": 1,
    "bones": {"HandL": ""},
    "face": true
  }
}
```

`bones` 和 `shapes` 用目标名作键，来源名作值。空字符串停用映射。`face` 控制表情。指定 `root` 后，该目标骨骼接受来源相对绑定姿势的位移，`ratio` 在 0 到 10000 之间，默认为 1。其余骨长和缩放由目标模型提供。两套骨架应使用一致的模型坐标约定。基础动画、来源动作和控制轨有各自的循环设置。

`model` 和 `transfer.model` 均相对于控制文件，允许用 `../` 引用 `assets` 内的其他目录。用资源管理器或 `tenon assets --move` 移动模型时，相关路径会一起更新。按控制文件打包也会收集两端模型。

## 游戏和验证

游戏初始化时创建 `import("tenon.engine.animation.controls").Controls()`，调用 `open_at(scene.rig,file,assets)`。每次先采样基础姿势，再 `apply(seconds)`，成功后调用 `scene.rig.commit(scene)` 更新蒙皮。失败时读取 `error`，本次求解对姿势的改动会回退。不要在上一次已经叠加的姿势上重复调用。

`find("Reach")` 返回控制索引，找不到返回 −1。用 `weight(i,w)` 混合，用 `target(i,point)` 临时覆盖目标，用 `resume(i)` 交还给轨道。这样可以在游戏中动态跟随鼠标或交互物。

```sh
tenon preflight Rehearsal --json
tenon motion Rehearsal/assets/Courier.glb --check-rig Rehearsal/assets/Courier.rig.json
tenon motion Rehearsal/assets/Courier.glb --check-rig Rehearsal/assets/Balance.rig.json
tenon assets Rehearsal --strict
```

预检检查结构、关键帧与路径。后两条命令需要完整 SDK，会加载模型，绑定通道，并在起点、时长的 37.5% 和 75% 处求解及提交蒙皮。发布前还要检查动画接缝、接触点和极限姿势。

在 [物理资产编辑器](physics.md)为骨骼添加刚体和关节，可从当前动作切入布娃娃模拟，再混合回动画。运动学骨骼能跟随动作，动态骨骼能把姿态写回蒙皮。

与 Epic 的 [IK Rig 动画重定向](https://dev.epicgames.com/documentation/en-us/unreal-engine/ik-rig-animation-retargeting-in-unreal-engine)和 [Full-Body IK](https://dev.epicgames.com/documentation/unreal-engine/control-rig-fullbody-ik-in-unreal-engine) 对照，当前支持单链和多目标联合求解。关节可设局部总转角、刚度与逐轴范围。[动作匹配](matching.md#足部锁定)提供平地接触检测和脚滑校正。
