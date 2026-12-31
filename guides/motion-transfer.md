# 在不同角色之间共享动作库

同一段跑步动作可以供不同身材的角色检索。主库负责目标骨架、检索关节、速度权重和落脚设置。关联库保留自己的角色、动画片段和播放参数。每个来源独立配置一次，多个目标角色可以各自保存映射。

## 在编辑器里试跑

1. 在 `motion` 工程内打开 `assets/Courier.match.json`。把另一份带有动画的 GLB 导入 `assets`。用引擎源码试验时，可导入 `samples/library/characters/Courier_L1.glb` 并命名为 `Runner.glb`。
2. 给第二个模型创建动作库 `Runner.match.json`，选择运动根 `Root`、关节 `Hips` 和 `FootL`。保留一个 `Run` 片段，设置向前速度为 6 米每秒。保存。
3. 回到主库，在「关联动作库」选取这个文件。模型路径不同时，编辑器会自动启用重定向。两个库的运动根自动对应。其余骨骼首次按名称匹配。
4. 在「检索范围」选择 `Runner`，预览向前跑。角色保持主库的外形。舞台会标注「重定向」，检查器显示所有来源的片段数和缓存大小。追加一个步骤，切换到「当前文件」，检查两段动作之间的过渡。
5. 如果预览提示 `FootL` 无法对应，打开「通道映射」。主库的姿势关节排在最前面。为每个关节选择不同的来源关节，应用后再看脚踝位置。改动可撤销，保存后重开仍保留映射。检索范围只在预览中生效。

## 两套命名方式

假设主库使用 `Root` 和 `FootL`，来源库使用 `Base` 和 `Ankle`。将这一项加入主库的 `libraries` 数组。与上面的同名示例相比，这里需要手动对应左脚。

```json
{
  "name": "冲刺",
  "source": "Runner.match.json",
  "transfer": {
    "bones": {"FootL": "Ankle"},
    "ratio": 0.9,
    "face": true,
    "shapes": {"Smile": "Happy"}
  }
}
```

- `bones` 和 `shapes` 的键是目标名称，值是来源名称。没有表情的模型去掉 `shapes`。禁止表情时使用 `face: false` 并去掉表情映射。
- 位移倍率 `ratio` 默认为 1，范围是 0 至 10000。它缩放来源根节点相对绑定位置的平移，保留目标的骨长和比例。显式指定的 `velocity` 或 `turn` 仍以主库实际使用的米每秒和度每秒计算。
- 空字符串可让非必需通道保持目标的绑定姿势。主库的运动根和检索关节必须能映射，检索关节应位于来源运动根下。重名、重复指向同一检索关节或使用另一条骨架树时会拒绝建库。
- 如果角色的关节轴、朝向或比例差异很大，先检查绑定姿势，在目标上设置[落脚参数](matching.md#足部锁定)。位移倍率不能代替肢体校准。

## 加载与诊断

```sh
tenon motion assets/Courier.glb --check-match assets/Courier.match.json
tenon assets . --strict --json
tenon render --scene assets/Courier.glb --motion-pose pose.json \
    --match-source assets/Runner.glb --headless --backend cpu -o frame.png
```

文件加载使用 `player.open(rig,file)`，它会解析库与各自的模型路径。资源移动、打包和导入会追踪所有相关模型。来源库应为独立文件，主库最多直接关联 15 份。

预览文件 `pose.json` 的 `match` 是主库内容，`libraries` 按引用顺序放入每个子库的内容，`steps` 是[动作输入](matching.md)。预览器只读取调用端明确提供的模型。每个带 `transfer` 的关联库按出现次序给出一个 `--match-source`，同模型引用跳过。Bid 使用 `player.paired(rig,doc,documents,sources)`，最后一个参数为与命令行次序相同的字符串列表。网页视口使用 `matchSources` 数组。

报告中的 `retargeted` 标明当前片段是否来自另一角色，`bakedClips` 为重定向片段总数，`bakedBytes` 只计算双精度姿势数据。重定向失败时，原有索引和正在播放的姿势都会保留。

## 采样和内存

建库时以主库频率采样每个来源，保留区间终点。旋转按四元数球面插值，根位移和表情按线性插值。快速挥动和短促表情可能需要更高的主库采样率。原生片段继续用模型自己的曲线。

每个重定向采样包含三个根位移分量、每个已映射节点的四个旋转分量和目标表情权重。全部来源合计最多存储 6,000,000 个双精度分量。每个片段含终点的样本数乘以来源和目标的节点数之和，所有片段累计不超过 32,000,000。另需满足[数据库总预算](matching.md#预算与边界)。
