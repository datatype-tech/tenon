# 第一人称移动、台阶与碰撞查询

可先用[海岛模板](landscape.md)体验角色控制，或在关卡视口点选落点，检查出生点净空、路点和落水复位。

在 Bid 脚本中组合三个组件。[`Fixtures`](../engine/physics/level.bid) 从场景建立静态碰撞体，[`Character`](../engine/physics/character.bid) 解决胶囊移动，[`Walker`](../engine/gameplay/first_person.bid) 再加入行走、视角和跳跃规则。游戏也可以只用前两个组件，自己决定速度与镜头。

## 最小接入

下面的字段和方法放在游戏对象里。加载场景后从 `begin(options)` 调用 `spawn(options,scene)`，每个固定步把 `Command` 交给 `move(cmd,dt)`。场景要有一块声明 `collider=box` 的地面，出生点附近留出至少 1.8 米的净空。

```bid
private var space=import("tenon.engine.physics.world").Space();
private var fixtures=import("tenon.engine.physics.level").Fixtures();
private var actor=import("tenon.engine.gameplay.first_person").Walker();

private var spawn(options,scene) => {
    options.game.pad.dual_stick();
    if (!space.open_shared([0.0,-9.81,0.0])) return false;
    if (!fixtures.load(space,scene.world,false)) {
        space.close();
        return false;
    }
    if (actor.reset(space,[0.0,0.0,4.0],0.0,0.0)) return true;
    this.release_player();
    return false;
}

private var move(cmd,dt) => actor.tick(space,cmd,dt);

private var release_player() => {
    fixtures.clear(space);
    space.close();
}
```

结束和换关前调用 `release_player()`。同一组 `Fixtures` 只能绑定一个空间，`clear` 只删除自己创建的刚体。创建失败会清掉本批已有刚体，`fixtures.error` 含实体名和原因。物理空间也可用 `open_jolt` 指定完整版 Jolt。采用 `open_shared` 时完整、轻量和网页共享同一套刚体求解器。

## 移动与视角

坐标系以米为单位，Y 朝上。脚底中心是 `actor.body.foot`，朝向 0 度沿 −Z，正偏航向右，正俯仰向上。将镜头原点设为 `actor.eye()`，目标设为该点加 `actor.aim()`。固定相机实体会覆盖程序设置，切到角色视角时解除跟随。

| 输入或字段 | 默认行为 |
| --- | --- |
| `move`、`aim` | 沿水平右方、前方移动，斜向输入合并限速。步速 3.5 米/秒，地面与空中加速度不同 |
| `turn`、`pitch` | 水平转向和俯仰，最大速率分别为每秒 220°、155°，可调 `sensitivity`。俯仰范围 ±86° |
| `guard` | 按住蹲下，降低视点与速度。松开后逐步起身，每次变高都先检查顶上空间 |
| `dash` | 向前冲刺 0.68 秒，峰值 6.1 米/秒。蹲下终止冲刺 |
| `jump` | 离地后保留 95 毫秒起跳机会，落地前 120 毫秒内按下可缓冲。默认起跳速度 5.7 米/秒 |
| `footstep`、`landed` | 按实际地面行程触发脚步，落地时给出撞地前的下落速率，可驱动音效与手柄振动 |
| `motion` | 设为 0 可关闭步行晃动及台阶平滑，不改变碰撞或行程 |

推荐固定 60 Hz，`0 < dt <= 0.1`。一次性动作只在边沿传入。移动组件不会自动推进刚体世界。使用动态刚体时在游戏固定步中单独调用一次 `space.advance(dt,substeps)`，按场景需要决定先后次序。把墙面穿透测试、脚步和警戒检查也放在固定步，避免录制与重放受渲染帧率影响。参阅[四轴输入和录制](ui.md)。

## 胶囊与台阶

- `Character.move(space,delta)` 接受整步位移。默认半径 0.30，高 1.8，表面间隙 0.001 米。记录 `wall`、`ceiling`、`floor`、`surface` 和 `distance`，可用 `grounded()` 判断支撑。零位移可用于出生定位或检查脚下支撑。
- 默认台阶高 0.32 米，贴地距离 0.14 米，最大可行走坡度 46 度。抬脚前检查头顶、正前方及落点，前探不会给水平移动额外加速。`resize(space,height)` 会拒绝被天花板挡住的起身。
- 在开始一局前可配置 `layer` 和 `ignore`。角色以运动学方式查询世界，需要对动态物体施力或跟随运动平台时由游戏规则处理。
- `fixtures.load(space,world,false)` 只读取声明了碰撞的物件。传 `true` 可推断常见几何体，`collider=none` 始终排除。支持父变换及局部 `collider_size`、`collider_offset`。圆柱采用定向包围盒，非均匀缩放下的球和胶囊保守包围。复杂洞口需拆分碰撞体。
- 用 `fixtures.body(entity)`、`fixtures.entity(body)` 互查。静态绑定只在加载时读取变换。移动门或掩体时同时更新物理位置，或为其单独创建运动学刚体。

## 直接查询

`space.sweep(foot,delta,radius,height,layer,ignore)` 以竖直胶囊扫过一段位移，高度包括两个半球，等于直径时就是球。静态层为 0，运动层为 1，全部为 −1。忽略值 0 表示不排除刚体。返回 0 到 1 之间的最早命中比例，−1 代表未命中，−2 表示参数无效。零位移可检查初始重叠。

命中后立刻读取 `space.hit()`、`space.normal()` 和 `space.depth()`，下一次查询会覆盖结果。接触法线指向玩家，深度用于修正初始穿入。贴着表面平行移动不产生阻挡。视线使用 `cast(origin,delta,layer)`，静态遮挡也可以用 `blocked(from,to)`。

共享物理在至少 24 个刚体时按需构建静态包围盒树，移动层使用实时位置。新增或重定位静态体后下次查询重建，频繁变化的对象优先用运动层。[性能与复现方法](performance-portable.md#碰撞与视线查询)列出了首次构建和稳定查询的不同成本。

验证可运行 `ctest --test-dir build -R '^physics\.' --output-on-failure`。用例覆盖斜坡、台阶、拐角、穿透恢复、低顶、出生点、重放、变换与刚体增删。
