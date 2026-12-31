# 声音、动画和物理

本页的模块路径用于 Tenon 源码树。通过 `tenon init` 创建的游戏从 `tenon.engine.*` 导入 SDK。查看完整的会话示例可从 [Crossing](../samples/game/crossing.bid) 开始。

## 输入与行为

`engine.gameplay.loop.Game` 是游戏入口的 Bid 接口。

| 回调 | 用法 |
| --- | --- |
| `begin(options)` | 加载场景、建立物理世界和混音器，返回是否成功 |
| `step(command)` | 每秒推进 60 次，处理玩家和游戏状态 |
| `pilot()` | 为 `--demo` 产生普通输入。游戏和回放都从相同的量化命令推进 |
| `audio(samples)`、`live(seconds)` | 分别用于离线采样和向窗口音频设备供给缓冲 |
| `draw(frame,capture)` | 提交当前姿态和粒子、调用 `capture.render`、绘制 HUD |
| `stats()`、`end(success)` | 输出结果、完成录音与释放资源。初始化失败时也会清理 |

`engine.platform.actions.Actions` 按名字分配动作编号。`key` 绑定键名，`button` 的设备号 0、1、2 对应键盘、鼠标、手柄，`stick` 接收轴、增益和死区。每轮 SDL 轮询后调用 `update()`，用 `pressed`、`released`、`held` 和 `value` 查询。在两次模拟之间发生的短按要保留到下一个 tick。默认实现见 `engine/gameplay/controls.bid`。

需要为实体挂行为时，实现 `engine.gameplay.actor.Behavior` 的 `begin`、`tick`、`draw`、`end`。`Actor` 通过带代际的实体句柄检查宿主是否仍有效。游戏中的旗帜是一个完整示例。新逻辑可以直接放在 Bid 文件中，无需修改原生库。

轻量播放器沿用同一组游戏回调和命令，窗口与输入实现见 [portable](../engine/portable/loop.bid)。Web 支持键鼠、手柄和屏幕触控，浏览器第一次用户手势后才启动实时音频。轻量版使用自己的空间声与共享刚体求解器，适配范围见[发布指南](portable.md)。

## 混音和 3D 声音

`engine.audio.mixer.Mixer` 使用 48 kHz、每块 256 采样、最多 48 个并发播放声部。用 `seek(voice,seconds)` 从下一个混音块开始重新定位有效声部，时间范围包含开头并排除片尾。音乐、音效、环境和对白可以分别调音量，再经总线输出。WAV 与 Ogg Vorbis 可以使用[分块解码](#分块解码)。

### 分块解码

`m.load(path)` 将不超过 30 秒的常用音效解码为连续采样。更长的片段默认按需解码，缓存为 256 KiB。`m.stream(path,kib)` 对短、长片段都使用分页，缓存可以从 64 调到 1024 KiB，步长 32 KiB。返回负数表示打开失败。预读和定位的时间单位为秒。

```bid
const bed=m.stream(path,128);
if (bed<=0 || !m.prefetch(bed,0.0)) return false;
const voice=m.play(bed,1,true,0.6,1.0);
if (voice<=0 || !m.prefetch(bed,12.0) || !m.seek(voice,12.0)) return false;
```

- 缓存以 4096 个源采样帧为一页，保留最近使用的页。同一片段的多个声部共享缓存，连续读复用解码器，跳转后按源采样定位。循环和变调可以跨页。混音器用线性插值转换到 48 kHz。
- `prefetch` 同步读取当前位置和下一页，末页只读本页。请在加载场景或确定即将跳转时提前调用。缺页也在混音线程同步处理，慢盘与多个相距较远的声部可能引起停顿。坏页输出静音，驻留期间不重复读取。
- `cache_bytes(clip)`、`resident_bytes(clip)`、`page_reads(clip)`、`page_seeks(clip)` 和 `page_errors(clip)` 分别返回 PCM 缓存上限、已使用槽位字节数、读页次数、非连续定位次数和失败页次数。全解码片段均返回 0，失效句柄返回 -1。缓存上限不含文件、解码器状态和暂存空间。
- 分页支持单、双声道 8–192 kHz 的 PCM WAV（8、16、24、32 位或 32 位浮点）和 Ogg Vorbis，最长两小时。完整 Linux 版直接读取磁盘文件，最大 1 GiB。设备关闭或卸载片段会释放缓存并关闭文件。SDL 另外支持的短 WAV 格式沿用整段加载，文件不超过 32 MiB。
- 轻量客户端从随包常驻的编码字节读取，单个音频最多 256 MiB，还受打包总量约束。按需解码可以降低 PCM 内存用量，无法减少首次下载的音频数据。

### 输出布局

| `--layout` | 输出 |
| --- | --- |
| `headphones` | 默认值，Steam Audio 双耳 HRTF，立体声文件 |
| `stereo` | 双扬声器声像 |
| `5.1` | 六声道，需匹配设备或多声道播放器 |
| `7.1` | 八声道，需匹配设备或多声道播放器 |

```sh
./build/bin/tenon play --headless --demo --backend cpu --layout 7.1 \
  --width 160 --height 90 --audio-out build/spatial.wav -o build/last.png
```

在 `open(layout,live)` 之后调用 `load(path)`。例如下面几行把钟放在听者左前方。调用者负责检查句柄、推进混音器和关闭资源。

```bid
const a=import("engine.audio.mixer");
var mixer=a.Mixer();
const zero=[0.0,0.0,0.0];
if (!mixer.open(a.headphones,false)) return 1;
const bell=mixer.load("samples/game/audio/bell.wav");
const voice=mixer.play_at(bell,a.effects,false,0.9,1.0,[-2.0,0.0,-3.0]);
const ok=voice>0 && mixer.listen(zero,[0.0,0.0,-1.0],[0.0,1.0,0.0],zero) &&
    mixer.record("bell.wav") && mixer.advance(96000) && mixer.finish();
mixer.close();
return ok ? 0 : 1;
```

- `play` 保留非空间声道，适合背景音乐。`play_at` 创建空间声源。`source` 更新位置、速度、参考距离和遮挡值。遮挡量来自游戏，例如为墙后声源调用 `Space.blocked`。声音随距离、角度和相对速度变化。
- `bus`、`fade`、`stop`、`pitch`、`room` 控制混音。房间效果由 Bid 延迟反馈生成。当前没有全场景声学烘焙。
- 无头模式以整数采样边界推进，60 Hz 每步对应 800 个采样。`record` 和 `finish` 输出 PCM16 WAV。交互模式通过 `pump` 向设备补充数据，实际延迟和扬声器映射取决于驱动。

## 骨骼、面部和镜头

[动画状态机与离线编辑器](motion.md)可从 glTF 导入动作，设置数值、事件条件和渐变，并导出游戏可加载的状态图。

需要组合动作、表情、物体和镜头时，参见[过场动画](cinematics.md)。其中包含可运行的多轨 JSON 示例、事件触发、动作重定向和二维混合空间。

```sh
./build/bin/tenon --scene builtin:Courier --list-clips
./build/bin/tenon --scene rehearsal --time 1.95 --width 256 --height 192 --spp 2 -o build/pose.png
./build/bin/tenon --scene prologue --time 2.4 --lang zh --width 320 --height 180 --spp 2 -o build/close.png
./build/bin/tenon --scene wind --time 2.4 --width 320 --height 180 --spp 1 -o build/wind.png
```

1. 用 `Rig.sample` 读取基础动作。旋转使用四元数插值。`snapshot`、`crossfade` 实现动作过渡。`Montage.add` 和 `sample` 支持按绝对时间定位多个片段。
2. 用 `Rig.layer` 叠加子树动作，或者用 `Mask.branch` 和 `Rig.masked` 调整每根骨骼的权重。`Controller.tick` 处理移动、腾空、落地、开火和格挡。`RootMotion.extract` 可读出前后时刻的根位移。
3. 在模型局部空间调用 `ik.solve` 做双骨骼 IK，`motion.aim` 控制头部朝向。`Expressions` 可调笑容、注视、眨眼与口型。`FaceTrack.cue` 指定表情开始、峰值、结束和强度，`syllable` 指定 A/E/I/O/U 口型。也可用 `Lips.bake(mixer,clip)` 烘焙音频口型，通过 `Lips.apply(rig,line,time,power)` 按秒采样。手工元音轨可覆盖自动口型。详见[对白与嘴形](cinematics.md#用对白带动嘴形)。
4. `Rig.commit` 将当前姿态和形变权重写到场景。`Capture` 成功后保存前一帧的顶点，计算运动向量。多个关卡角色可以分别指定 `clip`、`offset`、`speed` 和 `loop`。
5. `engine.cinematic.sequence` 处理镜头、事件和字幕，硬切会使历史失效。`--scene rehearsal` 与 `--scene prologue` 展示十秒表演和叙事镜头。`play --intro` 将序章接入正式游戏，支持暂停、跳过和输入录制。

## 物理与特效

[物理资产与骨骼](physics.md)介绍碰撞体、六类关节、运动学跟随与角色倒地。[粒子系统](particles.md)介绍发射器、事件和光追预览。

要做步行、跳跃、蹲伏和沿墙滑动，可从[第一人称角色和胶囊查询](first-person.md)接入场景碰撞、台阶和四轴视角。

`engine.physics.world.Space` 持有一个独立物理世界。`open(g)` 按平台选择，完整 Linux 版默认 Jolt，轻量版默认共享求解器。需要在开发机、网页和桌面客户端复现同一玩法时，显式调用 `open_shared(g)`。要求 Jolt 的玩法可以调用 `open_jolt(g)`，未链接 Jolt 的客户端会返回失败。打开后用 `backend()` 对照 `engine.physics.world.shared` 或 `jolt`，关闭后返回 0。完整版可以同时使用两种世界，各自的刚体编号只在所属世界内有效。示例关卡 `samples/game/route.bid` 固定使用共享模式。

`g` 指定三轴重力，`box`、`sphere`、`capsule` 创建静态、动态或运动学物体。`impulse`、`velocity` 和 `place` 改变运动，`advance(dt,substeps)` 推进求解。`cast(start,delta,layer)` 的第二个参数为射线位移，命中返回路程比例，负数表示未命中。`floor_at` 用三条射线判断落地。结束时调用 `close()`。

共享求解器通过局部坐标上的分离轴和线段距离检测接触。对单个子步内位移大于自身最小半径的物体，按相对直线运动求最先碰撞的时间，解算冲量后推进剩余时间。覆盖有向盒、球、胶囊体的任意两两组合。每步最多自适应到 32 个子步，每个子步最多切分 8 次撞击，超出次数的余下时间继续离散求解。高速旋转、初始互穿、极端尺度和复杂堆叠仍需实测。跨端应使用相同的固定时间步、子步数和物体加入顺序。测试用 180 步小球轨迹按千分之一量化对照，浮点数或所有场景的逐位相同没有保证。

`engine.physics.fabric.Panels` 将模拟网格和显示细分分开，支持锚点、碰撞、脉冲和风。`engine.physics.strands` 与 `engine.render.groom` 用于发束动态与几何生成。`samples/wind` 展示旗帜、披风和头饰的联动。

`engine.effects.emitter.Emitter` 用 `burst` 瞬时发射，用 `stream` 按秒发射。粒子池上限为 512。可指定速度范围、寿命、起止颜色与半径、密度、重力、拖曳、扰动、反弹与拉伸。`scene.effects.tick(dt)` 更新模拟，渲染时自动上传。`engine.effects.battle` 组合烟雾、火花、火焰、闪光、爆炸和尘土，`samples/game/combat_view.bid` 将它们绑定到游戏事件。完整追踪路径求解烟雾透射和体积阴影，CPU 快速预览采用简化显示。
