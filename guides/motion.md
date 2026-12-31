# 动画状态机与离线编辑器

用角色模型建立一张状态图。图中保存动作名、播放方式、过渡条件和节点位置。动画关键帧仍放在 glTF 或 GLB 中。

```sh
tenon motion samples/library/characters/Courier_L2.glb \
  --graph samples/timelines/Courier.tnam -o Courier.html
tenon motion samples/library/characters/Courier_L2.glb --check samples/timelines/Courier.tnam
```

要在基础动作上叠加手部 IK、注视、表情、关键帧或其他模型的动作，请看[骨骼控制与重定向](rigging.md)。

排练场可按 L 在[动作匹配](matching.md)和基础动画图之间切换。两者都能叠加手臂动作、IK 和布娃娃。

## 复现一次混合姿势

在[项目编辑器](ide-cinema.md#动画状态机)的「模拟」下方下载 `.pose.json` 输入记录。例如，在示例中把 `speed` 设为 0.3，步长设为 0.09 秒，推进两次。第一步进入 Walk，第二步走完 0.18 秒渐变的一半。将记录和对应的角色模型传给引擎即可重新得到同一个姿势。

```sh
tenon render --scene samples/library/characters/Courier_L2.glb \
  --motion-pose Courier.pose.json --headless --backend cpu \
  --width 1280 --height 720 -o half.png
```

输出中的 `Tenon pose |` 后面是状态、片段、过渡索引、播放秒数、播放进度、混合权重与步数。索引从零开始，本步没有切换时为 -1。`--motion-pose` 不能和 `--clip` 一起使用。

记录包含 `graph` 和 `steps` 两个字段。`graph` 是完整的第 1 版动画图，`steps` 是按顺序执行的数组。每步必填秒数 `dt`，可选 `set` 数值参数对象和 `fire` 事件名数组。数值跨步保留，事件只在当步生效。例如以下是前述操作的 `steps` 字段。

```json
[{"dt":0.09,"set":{"speed":0.3}},{"dt":0.09}]
```

单张图上限 1 MiB、256 个状态、2048 条过渡和 256 个信号。每份记录最多 1024 步，共 2 MiB。导出后可以重置模拟继续调试。

## 调整动作

1. 打开生成的 HTML。去掉 `--graph` 可以从第一个动作建立新图。右侧骨架取自动作的关节位置采样。拖动观察角度和时间条，或暂停后选择任意状态开始播放。
2. 双击数值输入框编辑 `speed`。在示例中，速度超过 0.1 进入行走，达到 0.75 切换为奔跑，降到 0.6 以下再回到行走。按“触发 jump”可打断当前动作，跳跃播放完回到待机。
3. 拖动节点调整布局，点击节点或用上方菜单选择状态，重命名会更新引用。用“＋ 状态”添加动作，选择入口，再用“＋ 过渡”连接其他动作。选中连线或表格行可调整退出时间、渐变和优先级。移除状态会同时移除相连的过渡，支持撤销和重做。
4. 导出 `.tnam` 到游戏的 `assets/`。将上面的 `--check` 参数改为导出的路径，用游戏实际使用的模型复核。文件名和动作名区分大小写。也可在重新打开编辑页后导入已有图，修改仅在导出后保留。

编辑器完全离线。在最多 128 个片段、512 个节点的模型上，每个片段约按每秒 24 次、最多 121 帧采样，超出总预算时降低采样率。预览用关节位置插值示意动作，实际游戏按骨骼局部变换、四元数和变形目标进行采样。模型最终外观、蒙皮、根运动与碰撞请在游戏内核对。

## 分层状态机

[排练场动画图](../templates/motion/Courier.tnam)用基础层控制走、跑、跳，另用一张图控制左臂。按 J 或触屏上的 ◇ 触发敬礼。游戏代码用 `motion.fire("salute")` 发出单帧事件，用 `motion.set("raise", amount)` 让手臂淡入和淡出。每帧调用一次 `motion.advance(scene.rig,dt)`，再提交骨骼。

第 1 版图可选顶层 `layers` 数组。每个叠加层有独立的入口、时钟、渐变和过渡顺序。最多 8 层，按数组顺序合成，不能嵌套。单个图最多 256 个状态、2048 条过渡。全部图共享 256 个信号，同名信号必须同为事件或同为数值。一次事件可以同时触发多层。所有层都更新后才会清空事件。

| 字段 | 用途 |
| --- | --- |
| `name`、`graph` | 唯一图层名及完整子图。跨层可以有相同的状态名 |
| `root` | 模型中能唯一确定的骨骼名，影响该骨骼及其子树 |
| `weight`、`input` | 固定权重 0 到 1，默认 1。可乘以一个钳制到 0 到 1 的数值信号，信号初值为 0 |
| `feather` | 0 到 256 的整数，默认 0。设为 2 时，根骨骼用 1/3 权重，子级 2/3，再下一层达到全权重 |
| `additive` | 默认 false，按权重覆盖前面的姿势。设为 true 时，叠加相对于绑定姿势的变化 |

权重为 0 时仍推进时钟、响应事件并维护过渡快照。过渡被打断时从该层当前渐变姿势开始，避免把其他层的姿势带进下次混合。加载时解析骨骼掩码、片段和输入槽，运行时共享一个临时骨架。原来的单层图可直接使用。

`motion.layers.count()` 是叠加层数，从零开始索引。用 `names.get(i)`、`state(i)`、`clip(i)`、`time(i)`、`progress(i)` 和 `transition(i)` 调试。区分层内过渡的 `weight(i)` 和该层当前的 `amount(i)`。姿势报告在 `layers` 数组中输出同样的数据，层时钟字段叫 `elapsed`。独立 HTML 工具保留叠加层，只编辑和模拟基础层。编辑叠加层请使用项目编辑器。

## 在游戏中驱动

```bid
private var motion=import("tenon.engine.animation.machine").Machine();

var init_actor(scene) => {
    const path=import("tenon.engine.assets.library").project()+"/Hero.tnam";
    return motion.open(scene.rig,path);
}

var animate(scene,velocity,jump,dt) => {
    if (!motion.set("speed",velocity)) return false;
    if (jump && !motion.fire("jump")) return false;
    if (!motion.advance(scene.rig,dt)) return false;
    return scene.rig.commit(scene);
}
```

每个角色有自己的 `Machine` 和 `Rig`。切换模型后重新加载。失败原因在 `motion.error`，图解析失败会保留原先的图。若还需要 IK、分层动作或表情，请放在 `advance` 和 `commit` 之间。内置 `Controller` 也能独立使用。详见[骨骼、面部和镜头](audio-animation.md#骨骼面部和镜头)。

- 格式见 [Courier.tnam](../samples/timelines/Courier.tnam)。版本 1 最多 256 个状态、2048 条过渡与 256 个信号。状态名和信号名最长 128 个 UTF-8 字节。用 `from: "*"` 表示任意起点，不重复进入当前状态。
- 每个固定步长先推进动作，再按声明顺序选取第一条满足条件的过渡。比较符支持 `>`、`>=`、`<`、`<=`、`==` 和 `!=`，数值信号初始为 0。事件只在本步有效，未被选中也会清空。无条件过渡请配置退出时间，避免连续循环切换。
- `exit` 是最早退出时刻占一次动作的比例，范围 0 到 1。循环片段完成首轮后一直满足时间条件。`fade` 单位为秒，范围 0 到 60。打断渐变时从当前混合姿态开始新渐变。播放倍率大于 0、上限 100。
- `state`、`elapsed`、`progress()`、`transition`、`weight()` 可用于调试。直接播放使用 `play(rig,name,seconds)`。工程内的图会随资源一起出包。也可在 `tenon.assets` 中列入 `timelines/Courier.tnam` 和 `library/characters/Courier_L2.glb` 使用 SDK 示例。

[运行时断言](../tests/bid/machine.bid)核对中断与混合。[浏览器测试](../tests/cli/machine.mjs)编辑后将图交给引擎检查。[发布测试](../tests/portable/gameplay.bid)在三个轻量平台加载并运行同一份图。
