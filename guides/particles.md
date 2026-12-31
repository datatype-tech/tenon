# 用发射器制作粒子特效

从 [铸造车间](../samples/levels/Foundry.tnm) 和 [喷泉资源](../samples/library/effects/Arc.tnfx) 开始。把相机移到火盆旁，停在 1.65 秒，观察高速火花沿速度方向拉长。击中地面后，另一个发射器在碰撞点产生短促的火星。

```sh
tenon effects samples/library/effects/Arc.tnfx --time 1.65
tenon effects samples/library/effects/Arc.tnfx --frames 97 --json > samples.json
tenon render --scene samples/levels/Foundry.tnm --time 1.65 --quality photo --spp 8 --backend cpu -o foundry.png
```

## 从空白工程开始

1. 在[编辑器](ide.md)的工程资源里新建粒子系统，保存为 `assets/Sparks.tnfx`。在发射器列表选择一行，检查速度、重力、颜色和形状。系统设置统一控制时长、种子、风和水平地面。
2. 在空白处拖动以环绕，滚轮缩放，中键或 Alt 拖动平移。拖动发射器手柄移动位置，Shift 改为沿视线移动，Ctrl 或 Command 启用吸附。
3. 在时间轴上选择两个时间点，添加发射关键帧，再调节偏移和速率。切换到源码可以直接编辑 JSON。撤销和重做沿用文本编辑器的历史。
4. 点击光追快照检查当前草稿，点击画面返回预览。保存后在关卡中引用同一个资源。相对路径从关卡所在目录开始计算。

```text
entity Sparks { type=effect; src="Sparks.tnfx"; pos=0,0.47,0; }
```

## 资源格式

下例在一秒内减小发射速率。落地时触发子发射器，手动发射器由游戏逻辑控制。

```json
{
  "version": 1, "seed": 42, "duration": 2, "loop": true,
  "wind": [0.3, 0, 0], "floor": 0,
  "emitters": [
    {
      "name": "Jet", "type": "spark", "shape": "disc", "extent": [0.12, 0, 0.12],
      "velocity": [0, 3, 0], "gravity": -7, "spread": 1, "lifetime": 1.5,
      "radius": 0.02, "endRadius": 0.005, "stretch": 0.03, "density": 2,
      "color": [8, 2, 0.2], "endColor": [1, 0.1, 0.01],
      "burst": 8, "keys": [{"time": 0, "rate": 32}, {"time": 1, "rate": 0, "ease": "smooth"}]
    },
    {
      "name": "Hit", "type": "spark", "trigger": "impact", "source": "Jet",
      "burst": 2, "lifetime": 0.25, "color": [4, 1, 0.1], "radius": 0.015
    },
    {"name": "Clap", "type": "flash", "trigger": "manual", "burst": 1, "lifetime": 0.1}
  ]
}
```

| 属性 | 含义 |
| --- | --- |
| `type` | `smoke` 参与烟雾遮光。`fire`、`spark`、`flash` 可以使用高于 1 的线性 RGB。 |
| `shape`、`extent` | 点 `point`、盒体 `box`、椭球 `sphere`、圆盘 `disc`。范围沿本地三轴给出。 |
| `start`、`end` | 相对系统起点的秒数。连续发射覆盖左闭右开区间，起点产生一次 `burst`。 |
| `rate`、`keys` | 每秒粒子数。关键帧时间相对发射器的起点，从 0 严格递增。可指定 `offset`、`rate` 和 `ease`。插值支持 `step`、`linear`、`smooth` 和 `cubic`。 |
| `trigger` | 默认 `time`。`impact` 与 `death` 必须引用同一文件内排在前面的发射器。事件和 `manual` 只允许正数突发量。 |
| `velocity`、`gravity`、`drag`、`bounce` | 初速度、竖直加速度、阻力和反弹系数。`floor` 为世界坐标中的水平面高度。 |
| `radius`、`endRadius`、`stretch` | 半径随寿命变化，显示下限 0.001。拉伸量随速度增加，长短轴之比最多 100。 |

## 游戏和回放

关卡加载时自动建立计划和第 0 帧。场景模板与角色排练模板负责推进时钟。自己管理循环时，每帧对同一个场景调用一次，避免叠加推进。

```bid
if (!scene.fx.advance(scene.world,scene.effects,dt)) return false;
const i=scene.fx.plan.find(actor,"Clap");
if (pressed && !scene.fx.fire(scene.world,scene.effects,i,point)) return false;
```

`actor` 是挂载资源的实体编号，`point` 为世界坐标。已经发出的粒子在世界空间继续运动。重播时调用 `scene.fx.reset(scene.world,scene.effects)` 并按原顺序重放手动事件和外部变换。`tenon effects FILE --fire Clap --time 0.05` 可单独检查一次触发。

- 每秒 120 步，每个发射器有独立的伪随机序列。循环只重复调度，跨过循环边界的活粒子继续运动。
- 一个文件最多 1 MiB、32 个发射器，每条轨道最多 256 个关键帧。时长范围为 1/120 秒至 60 秒。关卡最多 128 个发射器，共享 512 个粒子槽位。查看 `scene.fx.dropped()` 统计容量不足而放弃的粒子。
- 单次 `advance` 接受 0 至 5 秒。顺序采样复用历史，单次向前跳转最多 60 秒。向后定位需要从种子重建，目标限于前 60 秒。
- 命令行可输出 1 至 181 帧，帧数受不同物理时刻数量限制。`frames[].data` 每 14 个数依次记录发射器索引、类型编号、中心三分量、半径、轴三分量、短长轴比、线性 RGB 和有符号光学密度。正号代表可遮光烟雾。
- 快速视口按深度合成体积。拍照时逐样本积分至最近表面，在反射、透射和直射光的路径上再次计算衰减。预览、去噪、曝光和色调映射会影响最终像素。

## 与 Niagara 的范围

可对照 Epic 的 [Niagara 系统与发射器](https://dev.epicgames.com/documentation/unreal-engine/overview-of-niagara-effects-for-unreal-engine?lang=en-US) 和[事件处理](https://dev.epicgames.com/documentation/en-us/unreal-engine/events-and-event-handlers-in-niagara-effects-for-unreal-engine)。Tenon 当前提供参数化发射器、曲线、碰撞和消亡事件以及可复现的 CPU 求解。仍缺少任意模块图、通用 GPU 粒子模拟、网格表面采样与带状渲染。
