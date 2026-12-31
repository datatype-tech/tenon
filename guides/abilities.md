# 技能、属性与效果

打开 [Tenon Editor](ide.md)，点击文件栏的「新建」或命令面板中的「技能系统」。每个工程共用一份 `assets/tenon.abilities.json`。没有这个文件时，输入直接通过。初次创建会得到一个花费能量、暂时加速的 `Dash` 技能。

## 试一次冲刺

1. 选中 `Dash`。点「施放」，检查能量从 100 减到 75，速度从 6 增到 10，`Moving` 亮起。下方按时间倒序显示事件及提示名。
2. 点「+60」，再施放。能量每 30 帧恢复 5，此时剩下 60。两层 `Boost` 把速度提高到 14。在第 152 帧到期时，两层一起撤销，速度回到 6。
3. 点亮外部标签 `Stunned` 再施放，查看阻止原因和能量。手动开关只改变外部标签，效果授予的标签会持续到最后一个来源消失。
4. 重置模拟。填入 15 帧蓄力，施放后中断，能量和冷却都保持原值。把「触发」改为「按住」，在「按住」下连续模拟 60 帧。输入方式、触发条件和花费都按游戏逻辑结算。

「施放」发送一次指定技能的请求。按住测试会模拟真实的按键，按下型技能只在输入上升沿触发。纯模拟不会把标签、时钟或消耗写入工程。属性、效果、标签或技能改名时，文档内相关引用一并更新。变更可撤销，模拟从第一步重新开始。行为树或脚本里的外部引用需单独同步。无效 JSON 可在源码视图修复。

## 绑定动作与场景

技能使用每秒 60 步的游戏时钟。每步先处理[逻辑图](visual-rules.md)，再结算属性恢复、周期效果及到期事件，最后依次处理各技能。行为树和 `Game.step` 接收处理后的指令。录制保存原始输入，回放时重新结算。嵌入资源的客户端需要重新构建。

```json
{
  "version": 1,
  "attributes": [
    {"id":"Energy","max":100,"regen":5,"period":30},
    {"id":"Speed","value":6,"max":16}
  ],
  "tags": ["Moving","Stunned"],
  "effects": [
    {"id":"Boost","attribute":"Speed","amount":4,"duration":90,"stacks":2,"tag":"Moving","cue":"Trail"}
  ],
  "abilities": [
    {"id":"Dash","button":"dash","cost":25,"resource":"Energy","cooldown":45,"block":["Stunned"],"effects":["Boost"],"cue":"Rush"}
  ],
  "bindings": [
    {"entity":"TrailLight","field":"visible","source":"tag","key":"Moving"},
    {"entity":"Gauge","field":"y","source":"attribute","key":"Energy","scale":0.01,"offset":1}
  ]
}
```

| 设置 | 含义 |
| --- | --- |
| `attributes` | 1 至 32 个整数属性。`min` 默认 0，初值 `value` 默认 `max`，允许范围为 ±1,000,000。固定周期 `period` 可配合非零 `regen` 恢复或衰减。基础值和修正后读数分别限幅 |
| `tags` | 0 至 64 个标签。外部标签和效果授予的标签可同时存在 |
| `effects` | 1 至 128 个效果。无持续时间时立即改变基础值。持续时间内无周期时叠加临时修正，到期撤销。有周期时每次按层数改变基础值，到期时刚好触发的最后一次仍生效。也可只授予标签 |
| `policy` | `refresh` 叠层并刷新时间，周期计时保持原进度。`keep` 叠层且保留原到期时刻。`deny` 满层时拒绝整个技能。各效果上限为 1 至 16 层 |
| `abilities` | 1 至 64 个技能。`button` 可为 `fire`、`guard`、`dash`、`jump` 或留空。每键限绑一个技能，未绑定的输入保持原值。`trigger` 为 `press` 或 `hold`。成功释放的那一帧才向游戏输出按键 |
| `windup`、`cooldown` | 以帧计，0 至 36,000。蓄力每步重新检查条件，失败或中断时不扣费。冷却从成功施放开始 |
| `require`、`block` | 各最多 8 个互不冲突的标签。需要满足全部前置条件，并且没有任何阻止标签 |
| `cost`、`resource` | 仅使用基础值高于下限的部分。按声明顺序结算，同一帧先释放的技能可以影响后续技能。施放者的效果一起检查，通过后扣费并按顺序应用 |
| `bindings` | 0 至 128 个绑定。渲染时将读数乘 `scale` 再加 `offset`，写入同名实体局部坐标 `x`、`y`、`z` 或 `visible`。同一属性不可重复绑定。实体重新载入后自动恢复 |
| `cue` | 可选的事件名。游戏可根据事件播放音效、粒子或动作。模拟器只显示事件 |

名称为 1 至 64 个 ASCII 字母、数字或下划线，首位不能为数字。文件上限 128 KiB。按键消耗由玩家的技能表统一结算。若已有冲刺逻辑，先核实游戏端是否另有花费或冷却。

## 命中与目标

[《熔核》](flux.md)把普通飞弹、群体冲击和敌方光束放在同一份技能表中。打开 `assets/tenon.abilities.json`，选 `Lance`，将模拟面板切到「自身」并点亮 `Drone`。切到「目标」并点亮 `Pilot` 和 `Shielded`，点击「施放」。点两次「+30」，事件中出现「抵挡」，目标的 `Hull` 仍是 6。重置模拟，只给目标点亮 `Pilot`，重复实验，`Hull` 降至 4。角色选择框决定查看和修改谁，施放者始终是「自身」。

| 技能字段 | 结算方式 |
| --- | --- |
| `effects` | 必填数组。施放时对自己生效。只有命中效果时写 `[]` |
| `impacts` | 可选数组。每个目标在接触时独立结算。两组效果各最多 8 项，合计至少一项 |
| `targetRequire`、`targetBlock` | 分别列出目标必须具备和不能具有的标签。每组至多 8 项，不允许重复或冲突 |
| `maxTargets` | 同一次施放最多成功命中 1 至 64 名目标，默认 1。需要给多个目标施加效果或指定目标标签时应配置 `impacts` |

### 在 Bid 中执行一次命中

在 `Game.begin` 之后，`tenon.engine.abilities.runtime` 已加载本地玩家的技能定义。用 `runtime.actor()` 为其他角色创建各自的属性、标签、计时器和事件。以[无人机脚本](../templates/flux/wings.bid)为例。

1. 为一枚飞弹保留一个 `tenon.engine.abilities.impact.Impact()`。玩家施放的当步调用 `runtime.launch(shot,"Pulse",1)`。其他角色用 `shot.arm(actor,key,ownerId)`。只有当步成功提交过的技能才可装入，恢复检查点无法重发事件。
2. 游戏负责飞行与碰撞。命中时调用 `shot.send(id,target)`，接收者是本地玩家时用 `runtime.receive(shot,id)`。角色使用 1 至 2147483647 内稳定且不同的整数标识。同一角色多个碰撞体只计一次，施放者不能成为自己的命中目标。
3. 目标可以在飞行期间获得免疫。所有命中效果一起检查，失败不会扣掉可用目标数，也不会返还已支付的资源。用 `shot.reason(id,target)` 查询阻止原因，`shot.count()` 和 `shot.remaining()` 查询命中数与余量。复用前结束上一发，重开关卡时调用 `shot.clear()`。
4. 游戏若在处理输入后才切换暂停，可先启用 `runtime.reserve_pause(true)`，暂停键所在步会冻结玩家计时并清除瞬时输出。用 `runtime.suspend(true)` 冻结后续步骤，恢复时传 `false`。其他角色的 `step` 由游戏同步暂停。

### 选择多个目标

`tenon.engine.abilities.targets.Targets()` 支持 `sphere(center,radius,cap)` 与 `cone(center,direction,threshold,inner,outer,cap)`。后者用半角余弦作为阈值，0 选前半球，1 仅选朝向轴线，−1 包含整个球壳。容量为 1 至 64。每次配置都会清空旧结果。

先由项目筛掉友方、遮挡或无效对象，再逐个调用 `consider(id,position)`。结果按距离从近到远排列，等距时按角色标识升序。同一标识只保留最近的点。用 `count()`、`id(i)` 和 `distance(i)` 读取，以 0 为首项。模拟面板只演示一次施放与单个接收者的即时接触，实际飞行路径、队伍、命中范围和顺序由游戏决定。

## 读取与调试

在行为树黑板中选择「技能状态」，再填状态类型和名称。例如 `ability.attribute.Speed` 读取有效速度，`ability.fired.Dash` 在释放帧为 1。可用来源如下。

| 类型 | 名称 | 值 |
| --- | --- | --- |
| `attribute`、`tag` | 属性或标签 | 限幅后的有效值或是否生效 |
| `cooldown`、`casting`、`fired` | 技能 | 剩余冷却、剩余蓄力或该步是否施放 |
| `stacks`、`remaining` | 效果 | 层数或剩余时间 |

项目脚本可调用 `tenon.engine.abilities.runtime`。在 `Game.step` 中读取 `read("attribute","Speed")`，使用 `request("Dash")` 请求下步施放，`interrupt("Dash")` 请求中止蓄力。`add` 改变基础属性，`flag` 控制外部标签，`reason` 查询当前限制，`rejected` 给出本步未成功的原因。按 `0..count()` 遍历当步 `phase`、`key`、`cue` 和 `amount`。调用方自行处理视觉与声音。

在技能页选中一项，用 F9 设置断点或 Shift F9 观察。命令行的 `--watch ability.Dash` 逐步打印状态。`--watch 'ability.Dash:var.Energy<40'` 只打印能量不足 40 的帧。调试器可查看本步是否施放、蓄力、冷却、消耗、拒绝原因、属性值和关联效果层数。编辑器内模拟和真实试玩互相独立。

## 多角色与输入确认

自定义角色可共用一次编译的 `engine.abilities.book.Book`，每个角色分别启动 `engine.abilities.actor.Actor`。`snapshot` 和 `restore` 在本机还原相同定义下的计时器、按键边沿和待执行请求。`reconcile` 可在相同定义的两个角色之间直接复制状态。还原时清除事件，避免重复播放提示。

`engine.abilities.prediction.Prediction` 供只由输入驱动的角色使用。用 `start(book,window)` 预留 1 至 240 步历史。每步传 `predict(command.encode())` 得到过滤后的指令，返回 −1 时等待确认。按顺序调用 `accept(sequence,word)`，首帧序号为 1。确认有差异时仅重放后续输入。每次确认成功后消费一次 `events()`。未确认阶段可用 `read` 展示预测结果，用 `accepted` 读取已确认状态。

此接口覆盖单个角色的量化移动和按钮输入，外部标签、脚本请求、相机、界面动作和跨角色事件需要游戏另行同步。示例房间没有自动接入任意角色复制。完整的服务器校验、阵营与遮挡规则、异步技能任务与持久化仍由具体项目决定。

## 验证

```sh
ctest --test-dir build -R 'game\.abilit|editor\.(ability_sim|ide_abilities)|cli\.project(_flux)?$'
bid run -O2 --root . --link build/lib/libtenon_native.so tests/bid/bench_abilities.bid -- tests/ability-cases.json 48000 3 1
```

基准最后三项参数是帧数、延迟帧数和纠错间隔。间隔 1 表示每帧纠错，0 表示输入都匹配。比较相同设备上反复运行的耗时与内存，同时核对纠错次数、重放帧数和校验值。
