# 镜头、角色表演和过场动画

在[工程编辑器](ide-cinema.md#过场时间轴)中打开 `assets/*.film.json` 可以编辑、预览、检查和导出影片。原有的版本 1 JSON 时间轴放到工程的 `assets/` 目录后也能自动识别。

## 从一个镜头开始

[Watch.json](../samples/timelines/Watch.json) 是一段六秒的完整表演，使用 [MoonGate.tnm](../samples/levels/MoonGate.tnm) 里的角色和印记。先检查第 3.10 秒的表情，再按每秒 24 帧导出一遍。

```sh
T=./build/bin/tenon
$T render --headless --scene samples/levels/MoonGate.tnm --backend cpu --quality live \
  --timeline samples/timelines/Watch.json --lang zh --time 3.10 --width 800 --height 450 -o build/watch.png
$T render --headless --scene samples/levels/MoonGate.tnm --backend cpu --quality live \
  --timeline samples/timelines/Watch.json --once --lang zh --fps 24 --frames 144 \
  --width 480 --height 270 --sequence build/watch -o build/watch-end.png
```

`--timeline-draft 编辑副本.json` 让引擎读取未保存的时间轴副本，引用的语音文件继续按 `--timeline` 指定的原始位置查找。场景和时间轴都可以在各自的草稿上预览。

`--timeline` 可用于 `render` 和 `snapshot`。后者导出指定时间的静态几何。逐帧导出会在镜头切换、时间回绕或不连续的物体关键帧处重置时域历史。`--once` 在片尾保持最后的姿势。游戏中用 `play --intro`，P 暂停或继续，Enter 或空格跳过。《烬渡》有十秒序章，《逐潮》有四秒开场。

## 自定义时间线

在 `tenon init ... --template voyage` 创建的工程中编辑 `assets/Intro.json`。例如下面的镜头会拉向灯塔，钟声标记在第二秒触发。

```json
{
  "version": 1,
  "duration": 4,
  "fade": 0.2,
  "bars": true,
  "camera": [
    [0, [3.2,1.13,11.3], [-5.1,3.24,-11], 37,15,0,true],
    [4, [1.2,3.47,12.8], [-4.9,2.31,-6.17], 31,12,0,false]
  ],
  "markers": [[2,"bell"]],
  "captions": [[0.45,3.4,"Sail toward the light.","向灯塔出发。"]]
}
```

顶层用 `version` 和 `duration` 指定格式版本与总秒数。版本为 1，时长大于零且不超过 86400 秒。`fade` 同时控制首尾淡入淡出，不能超过时长的一半。`bars` 决定是否加宽银幕黑边。每条轨道可省略。时间单位是秒，角度单位是度。

| 轨道 | 每行数据和约束 |
| --- | --- |
| `camera` | `[时间, 位置, 目标点, 垂直视场角, 对焦距离, 光圈半径, 是否切镜]`。末尾可再加一个横滚角，默认 0 度。时间递增。位置与目标点不能垂直对齐。平滑段用 Hermite 插值，切镜时停止跨段插值。 |
| `tracking` | `[节点, 开始, 结束, 首尾渐变时长, 局部锚点, 权重, 模式]`。按时间排序，不重叠。 |
| `shake` | `[开始, 结束, 频率 Hz, 平移幅度, 摆动角度, 首尾渐变时长]`。最多 128 段，可叠加。 |
| `objects` | `[场景节点名, 关键帧数组]`。每帧为 `[时间, 位移, XYZ 欧拉角, 缩放, 显示, 跳变]`。局部变换使用绝对值，首帧为零，缩放必须为正。旋转在内部转换成四元数。 |
| `look` | `[通道名, 关键帧数组]`。按相机控制太阳时、雾密度和调色。 |
| `variants` | `[网格名, [[时刻, 材质名], …]]`。[切换整个网格使用的共享材质](ide-cinema.md#按关键帧切换材质)，空名称恢复原材质。 |
| `properties` | `[节点名, 通道, 关键帧数组]`。可控制灯光、表面颜色、自发光、透明度和材质图节点。 |
| `clips` | `[动作名, 占用时长, 播放倍率, 淡入时长, 片内循环]`。按顺序排列，时长总和等于整段时长。动作必须存在于当前骨骼。 |
| `face` | `[形态名, 开始, 峰值, 结束, 强度]`。三个时间严格递增，强度范围为 0 到 1。用模型的实际变形目标名。`A E I O U` 重叠时会限制总口型权重。 |
| `music`、`effects`、`ambience` | [音乐、音效和环境声](soundtrack.md)。每条允许独立设置片段、源偏移、淡入淡出和循环。 |
| `mix` | [五条混音总线的自动化曲线](soundtrack.md#文件格式)。 |
| `speech` | `[开始, 文件, 口型强度, 音量]`。相对时间线文件的 WAV 或 Ogg Vorbis 路径。强度 0 到 1，音量 0 到 4。 |
| `captions` | `[开始, 结束, 英文, 中文]`。使用 `--lang zh` 或 `--lang en`。 |
| `markers` | `[时间, 名称]`。按时间排序，位于片尾之前。事件由游戏解释，《逐潮》将 `bell` 绑定到已有钟声素材。 |

解析器拒绝不存在的节点、未知动作或表情、无效时间段以及重复或未知字段。整个文件最多 1 MiB，单个列表最多 4096 行。载入失败可查看 `Film.error`。

## 跟拍与拉焦

[航海序章](../samples/timelines/Voyage.json) 在原有机位轨道上叠加下列目标跟踪。船身受波浪影响，每帧先更新船的姿态，再求桅杆锚点的世界位置。权重从 0 平滑增至 0.38，在片尾减回 0。

```json
"tracking": [["Ketch",2.28,4,0.54,[0,2.21,0],0.38,"both"]]
```

- `aim` 调整朝向，`focus` 单独改变焦平面，`both` 同时调整两者。`follow` 按锚点与构图中心的偏差平移整个机位，保留镜头方向。锚点位置会受到节点缩放和旋转影响。
- 权重在 0 到 1 之间且大于 0。渐变时长不超过片段的一半，设为 0 时硬切。焦平面按前向深度计算。需要光圈半径大于零，才能看到背景虚化。
- `"shake": [[0.42,0.86,4.2,0.012,0.18,0.12]]` 在地面印记出现时施加一次短震动。频率在 0 至 60 Hz 内且大于零，平移幅度在 0 至 10 个世界单位内，角度在 0 至 30 度内，必须提供正的渐变时长。按绝对时间采样，可重复定位。游戏可设置 `film.timeline.shake.enabled=false`。
- 两条轨道都依赖 `camera` 关键帧。在自定义游戏中，先完成物体和角色的模拟，随后依次调用 `film.pose` 与 `film.timeline.camera`。

## 让光亮起

[示例时间线](../samples/timelines/Watch.json) 把主光从暖色变为偏蓝的月光，再回到初始值。地面印记在第 0.42 秒出现，随后主体和自发光逐渐变亮。以下两个通道可直接用在同一份场景文件里。

```json
"properties": [
  ["Key","light",[
    [0,[3.6,2.88,2.16],"cubic"],
    [1.64,[2.5,2.5,3.4],"cubic"],
    [6,[3.6,2.88,2.16],"cubic"]
  ]],
  ["Seal","opacity",[[0,0,"linear"],[0.78,1,"smooth"]]]
]
```

每个键使用 `[秒, 值, 插值方式]`。第一键时间必须为 0，之后严格递增。到达某个键的过渡方式由这个键指定。支持 `step` 跳变、`linear` 匀速、`smooth` 两端缓入缓出、`cubic` 单调三次插值和 `bezier` 自定义缓动。末键之后保持原值。跳变和回绕时会清空渲染历史。轨道可反向查找，动画采样不依赖绘制次数。

- `light` 使用节点绑定的光源，RGB 值是乘过强度的线性能量，各分量取 0 到 1000000。`color` 和 `emission` 使用材质的线性 RGB，各分量上限分别为 1 和 10000。
- `roughness`、`metallic`、`transmission` 和 `opacity` 使用 0 至 1 的标量。透明度轨道自动启用混合。各后端对透射和多层透明的支持范围见[场景指南](scenes.md)。
- `tint` 为线性 RGB。`color`、`tint`、`emission` 可以改用 `.r`、`.g`、`.b` 分量。例如 `["Light","emission.b",[[0,0.2,"linear"],[1,4,"smooth"]]]` 只改变蓝色发光。
- `ior` 范围为 1 到 4，`scale` 为 0.000001 到 10000，`amount` 为 0 到 1。
- [图节点](material-inputs.md#用时间线改变釉色)支持数值 `node.Rough`、线性 RGB `node.Glaze.rgb` 及单个分量 `node.Glaze.r`、`.g` 或 `.b`。键值范围为 −1024 到 1024。影片载入时检查类型和连通性。
- 可以绑定普通几何体或材质声明。同一材质的所有引用者会一起变化。同一分量只能被一条轨道写入，整组颜色与对应分量不能并存。需要独立变化时可[建立关联实例](surfaces.md#在关卡中创建材质实例)。轨道最多 1024 条，关键帧总数最多 65536 个。

### 贝塞尔缓动

`look` 和 `properties` 的关键帧沿用原来的三列格式。选择 `bezier` 时增添第四列 `[x1,y1,x2,y2]`。四个有限数值都在 0 到 1 之间。横轴是这一段已过时间的比例，纵轴是已完成的数值变化比例。曲线从 (0, 0) 到 (1, 1)。插值由终点键决定。下例先让曝光缓慢升高，再跳回原值。

```json
{
  "version": 1,
  "duration": 4,
  "look": [
    ["exposure", [[0, 0, "linear"], [2, 1, "bezier", [0.2, 0, 0.8, 0]], [4, 0, "step"]]]
  ]
}
```

这个例子在第 1 秒的曝光为 0.125 EV。引擎对横向三次曲线做二分求逆，再计算纵坐标。Bid 中可在 `Curves.track()` 后调用 `curves.bezier(time, [r,g,b], [x1,y1,x2,y2])`。颜色共用一个进度值，时间跳转和倒放得到相同的采样结果。用过早期 SDK 的工程，运行这类影片前需升级并重新构建游戏。

## 用对白带动嘴形

《烬渡》工程也可放入 `assets/Intro.json` 替换默认序章。复制 [Watch.json](../samples/timelines/Watch.json) 后，把自己的单人语音放在 `assets/voice/watch.wav`，保留镜头、动作、字幕以及 `face` 里的眉眼表情，把原来的手工元音换成下面的轨道。这个例子预留了 4.16 秒，语音要在六秒的片尾前结束。

```json
"speech": [[1.84, "voice/watch.wav", 0.9, 1]]
```

[BID 口型分析](../engine/animation/spectrum.bid) 对 48 kHz 双声道 PCM 去除直流偏置，以 20 毫秒为一帧，根据十个频带的强弱估计下颌开度和嘴唇展缩。它将邻近帧平滑成五个形态权重，可反复跳转采样。算法不做语音识别，背景音乐与噪声会影响动作，建议使用独立的人声轨。如果 `face` 手工元音在某个时刻有权重，就以手工结果为准。眉眼和笑容独立叠加。

- 强度大于零时模型需有至少一个 `A E I O U` 形态。无角色的《逐潮》可以把强度设为 0 做画外音。音量 0 仍可驱动口型。
- 每段按起始时间排列，不能重叠。最多 256 段，时长合计最多 300 秒。路径使用正斜线和相对子目录，不能包含父目录或盘符。用 `Film.load` 从文件加载。`Film.read` 读取没有资源目录的字符串，拒绝外部对白引用。
- `render --timeline` 可检查嘴形和字幕。录制实际游戏音轨可用 `tenon run 项目 -- --headless --intro --backend cpu --frames 144 --fps 24 --audio-out intro.wav -o intro.png`。模板默认不带配音。修改资源后需重新打包。
- 自定义游戏每步使用 `film.sync_audio(mixer,t,paused,speed)`，其中 `t` 是本步混音开始时的时间线秒数。进入新对白、暂停后恢复或大幅跳转时会定位声部，结束和跳过时用 `film.stop_audio(mixer)` 释放。传递普通 Bid 对象会复制播放状态，请在持有时间线的对象上直接调用。[交互展厅](showcase.md) 使用 同一接口变速播放全部音轨。倍率范围 0.125 到 4，音高随速度改变。对白经 `audio.dialogue` 总线输出，设备缓冲和混音块大小会影响听到的时刻。

## 在 Bid 游戏中调用

1. `Film.load(scene,path,true)` 装载单次播放的时间线。传 `false` 循环。
2. 模拟步调用 `film.timeline.advance(dt)`，读取 `fired`，按名字派发本步经过的事件。暂停用 `paused`，跳过用 `skip()`。预览跳转用 `seek(t)`，不会补放之前的音效。
3. 绘制前调用 `film.pose(scene,frame)` 应用姿势、表情和物体轨道，再用 `film.timeline.camera(baseCamera)` 取得镜头。保留原始相机，避免把上一帧结果再次累加。
4. 完成场景渲染后调用 `film.overlay(frame,capture,fonts,zh)` 绘制黑边、淡入淡出和字幕。参见 [Voyage](../samples/voyage/voyage.bid) 与 [Film](../engine/cinematic/film.bid)。

## 把动作复用于其他角色

[BlendSpace](../engine/animation/blend_space.bid) 用 `add` 注册动作、二维坐标和相位偏移，`triangle` 定义三角区域，`sample` 在同一归一化步态相位混合姿势。位置超出区域时投到最近的边。旋转四元数统一符号后再混合。《烬渡》的 [Controller](../engine/animation/locomotion.bid) 使用 Idle、Walk 和 Run 三个节点，再叠加上身动作。

[Retarget](../engine/animation/retarget.bid) 用 `bind` 记录两套骨骼的静止变换，`bone`、`morph` 可以补充异名映射，`motion` 指定根位移及比例。采样源姿势后调用 `apply` 并提交目标骨骼。目标肢体长度沿用目标骨架。映射跨层级时先求世界旋转，再转回目标局部空间。用 [retarget.bid](../tests/bid/retarget.bid) 的不同精度角色示例检查自己的映射。

## 互动对白与字幕

在《逐潮》标题页选“联络灯塔”。方向键选择，回车先补全当前句，再确认选项，Esc 退出。也可用指针或手柄。剧情放在工程的 `assets/Harbor.json`。选择迎战雷雨或黄昏出港会把事件传给 Bid 游戏逻辑。游戏录制会保留选择和揭示文字的时机。

最小对白文件可这样写。

```json
{
  "version": 1,
  "start": "pier",
  "nodes": [
    {
      "id": "pier",
      "speaker": ["Cape Light", "岬角灯塔"],
      "text": ["The tide is turning. Ready?", "要涨潮了。准备好了吗？"],
      "choices": [
        ["Leave at sunset", "黄昏出港", "", "sunset"],
        ["Stay here", "暂不开船", "", ""]
      ]
    }
  ]
}
```

每个选项依次给出英文、中文、下一个节点和事件名。节点为空字符串时结束，事件名为空字符串时没有额外动作。可返回上一步重问。每个节点必须从起点可达，且至少存在一条退出路径。文件上限 1 MiB，支持 1 到 256 个唯一节点，每个节点有 1 到 4 个选项。重复字段、悬空分支和封闭循环在加载时报告错误。

- 用 [DialogueBox](../engine/ui/dialogue.bid) 的 `flow.script.load(path)` 加载，失败时检查 `flow.script.error`。先通过 `show(focus,viewport,zh)` 建立焦点，再以 60 Hz 调用 `tick(focus,code)`。把 `flow.signal` 交给游戏逻辑处理。结束时恢复原界面的焦点。完整集成可读[航海仪表](../samples/voyage/instruments.bid)和[航海游戏](../samples/voyage/voyage.bid)。
- 通过 `draw(view,fonts,focus)` 叠加界面。双语排版会避开常见的行首标点，按单词换行，并保持常用组合字符、旗帜符号和连接符表情完整。能显示哪些字形取决于字体。正文超过四行时可在揭示后左右翻阅。
- 过场字幕与对白使用同一个 [Paragraph](../engine/ui/paragraph.bid) 排版模块。字幕每页最多三行，在原有时间段中均分显示时间，调整窗口或语言后重新排版。定位到时间线上的任意时刻可直接确定当前页。

## 相机调色与环境关键帧

[BlueHour.json](../samples/timelines/BlueHour.json) 在 14 秒内从日落推进到黎明前。每条 `look` 轨道从第 0 秒开始，时间严格递增。每个关键帧的第三列选择抵达这个值时的插值方式，支持 `step`、`linear`、`smooth`、`cubic` 和 [`bezier`](#贝塞尔缓动)。离散跳变会重置时域历史。

```json
{
  "version": 1,
  "duration": 8,
  "look": [
    ["hour", [[0,23.5,"linear"],[8,24.5,"linear"]]],
    ["bloom", [[0,0.15,"linear"],[5,0.37,"smooth"]]],
    ["exposure", [[0,0,"step"],[5,0.5,"cubic"]]]
  ]
}
```

| 通道 | 范围 | 含义 |
| --- | --- | --- |
| `hour` | 0 到 240 | 先插值再按 24 取余，可跨午夜。显式的 `--hour` 优先 |
| `fog` | 0 到 1 | 覆盖户外天气的雾密度，0 表示不消光 |
| `exposure` | −12 到 12 | 调色曝光补偿，单位 EV。独立的命令行 `--exposure` 仍控制显示变换 |
| `contrast` | 0.25 到 2 | 以 18% 灰为基准，默认 1 |
| `saturation` | 0 到 3 | 0 为灰度，默认 1 |
| `temperature` | −1 到 1 | 负值偏冷，正值偏暖，默认 0 |
| `vignette` | 0 到 1 | 边缘压暗强度 |
| `bloom` | 0 到 2 | 高亮辉光强度，可与场景自有的夜空辉光叠加 |

在游戏中直接设置 `scene.camera.grade.saturation` 等同名字段，或调用 `film.timeline.camera(view)` 取得带关键帧的镜头。完整运行时在 HDR 画面上调色，PNG 和颜色 PFM 都受影响，深度、ID 等辅助通道不变。用 `--profile` 查看 `grade` 耗时。轻量播放器的 `--fx 2` 在有限亮度的画面上近似调色和辉光，无法恢复已被截断的高光。较低画质保留太阳时及雾的变化。字幕和菜单在调色之后绘制。
