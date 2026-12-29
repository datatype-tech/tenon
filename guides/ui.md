# Bid 界面、图片与交互

游戏在 `draw(frame,capture)` 内先调用 `capture.render(frame,scene)`，然后调用 `capture.display(frame,0)`。两者返回真时，用 `Canvas(frame,capture.width,capture.height)` 在最终画面上绘制。界面不会进入光照或时域历史。短边单位为逻辑尺寸，缩放比例取 `width/410` 和 `height/270` 的较小值。

- [Canvas](../engine/ui/canvas.bid) 支持圆角、渐变、透明度、文字和图片。`line(ax,ay,bx,by,thickness,color,alpha)` 绘制带圆头且经过裁剪和抗锯齿的线段。`layer(x,y,opacity)` 移动原点并乘以 0 至 1 的透明比例。`crop(x,y,w,h)` 建立与父级相交的局部裁剪区，原点为裁剪区左上角。颜色为十六进制 RGB，绘制参数中的透明度取 0 至 255。
- [Box](../engine/ui/layout.bid) 的 `anchor` 按父容器剩余空间定位，`cell` 提供横向或纵向等分，`inset` 留出内边距。点击区域包含左、上边界，排除右、下边界。用 `local_x`、`local_y` 将像素坐标转换回局部坐标。
- 导航用 [Focus](../engine/ui/focus.bid) 维护焦点和按下的控件。将按键、鼠标、手柄映射为固定编号的 UI 操作，模拟步处理操作，绘制阶段读取结果。这样可将设置、对白和暂停放进同一份输入回放。表单见 [Form](../engine/ui/form.bid)，游戏用例见[设置页](../samples/game/settings.bid)。
- [Spring](../engine/ui/animation.bid) 在改变目标时保留速度。`window(time,start,stop,fade)` 适合短暂的完成提示。[Paragraph](../engine/ui/paragraph.bid) 缓存双语排版，支持逐字显示和多行截取。更长的剧情见[对白](cinematics.md#互动对白与字幕)。

## 中英文单行输入

[Field](../engine/ui/field.bid) 提供鼠标定位、拖动选区、水平滚动、光标和输入法预编辑下划线。[Line](../engine/ui/editor.bid) 独立于窗口，可直接用于表单测试。用 `reset(value,limit)` 打开或重置，`value()` 只返回已提交内容。单行最多 4096 个 UTF-8 字节，限制按显示单元计算，常见组合音标、国旗、连接符表情按一个单元移动。回车换行和制表符粘贴成空格。默认字体以中英文为主，缺少的图符可以选择、复制，但可能显示为缺字。

1. 在游戏中创建 `var field=import("tenon.engine.ui.field").Field();`，调用 `field.reset("",64)`。用 `cfg.game.menu.add("query",box,true)` 注册区域，用 `events.back(code)` 注册取消动作。
2. 每个交互 tick 调用 `field.tick()`、`field.pointer(canvas,fonts,box,size,menu,"query")` 和 `field.focus(canvas,fonts,box,size)`。只有一个控件能接收系统输入。失去焦点或关闭时调用 `field.stop()`。无窗口、回放或 `tenon.engine.gameplay.seek.active()` 时跳过系统事件。
3. 循环读取 `field.poll()` 直到返回 0。普通编辑返回 1。模块 `tenon.engine.ui.textinput` 的 `accept`、`cancel`、`previous`、`next` 分别代表确认、取消和上一个或下一个选项。取消恢复初始内容。游戏通过 `menu.events.post(id)` 记录确认结果。需要持久化玩家名称时，由游戏明确写入本地存档。
4. 在 `draw` 调用 `field.draw(canvas,fonts,box,size,hint,ink,accent,true)`，最后一个参数控制光标显示。文本区域与命中区域使用相同的根画布坐标。预编辑会替代选区预览，提交后整体加入撤销历史。

支持左右方向键、Home、End、Shift 扩展选区、Ctrl 加方向键或删除键按词操作、Ctrl+A/C/X/V/Z/Y 以及 Ctrl+Shift+Z。可以连续撤销 31 步。纯编辑测试用例见 [editor.bid](../tests/bid/editor.bid)，交互实例见 [search.bid](../samples/showcase/search.bid)。网页通过当前页面内的文本控件接收输入法和用户触发的剪贴板事件，不主动读取系统剪贴板。移动浏览器可能要求再点一次字段才能唤起软键盘。

## 导入字体

用 `Fonts().open_project(拉丁字体,中文字体)` 直接加载项目中的字体。参数相对 `assets`，留空表示内置字体。用法和发布清单见[项目网页与字体](web-template.md)。

## 跨端操作设置

在[项目编辑器](ide.md#操作设置)打开「操作设置」可改绑键盘、鼠标右键和手柄，调整网页触屏按钮及提示。配置文件固定为工程下的 `assets/tenon.controls.json`，启动游戏时读取，随资源一起导出。没有配置文件时沿用内置操作。以下示例停用 A，把向左移到 Q，让键盘 U、鼠标右键和手柄方块键都跳跃。

```json
{
  "version": 1,
  "bindings": [["A","none"], ["Q","left"], ["U","jump"], ["MouseRight","jump"], ["PadSquare","jump"]],
  "touch": [["left","left","‹","向左"], ["left","right","›","向右"], ["primary","jump","↑","跳跃"]],
  "hints": [["Q D","移动"], ["U","跳跃"]]
}
```

- `bindings` 每个输入至多出现一次。来源为 A 到 Z、0 到 9、`Space`、`Shift`、`MouseRight`、`PadCross`、`PadCircle`、`PadSquare`、`PadTriangle`、`PadL1`、`PadR1`、`PadL2`、`PadR2`。手柄面键依次对应标准布局的 A、B、X、Y。Shift 在网页和 SDL 中指左 Shift，Windows 轻量版按系统 Shift 键处理。不同键盘布局的物理位置与字母可能不同。
- 动作为 `left`、`right`、`aim-up`、`aim-down`、`jump`、`fire`、`dash`、`guard`、`start`、`pause`、`reset`、`mute`。`none` 停用该键的游戏动作。未列出的输入沿用默认设置。多个来源可以触发同一动作。方向键、摇杆、鼠标左键、菜单返回与调试操作保留。配置作用在记录 `Command` 之前，回放文件不会重新解释键位。
- `touch` 每项按位置、动作、标记、说明排列，位置支持 `left`、`right`、`primary`。左侧最多 2 个，右侧含主按钮最多 4 个，其中主按钮最多 1 个。触屏还支持 `previous`、`next`、`settings`、`back`，不接受 `none`。
- `hints` 每项按键名、说明排列，最多 8 项。键名用空格分隔。标记、键名、说明分别最多 12、48、96 个 UTF-8 字节。非空的 `touch` 和 `hints` 分别替换脚本对应布局，空数组保留脚本布局。自定义提示是固定文字，游戏 HUD 中自己绘制的按键说明、语言选择仍由脚本管理。
- 文件不得超过 64 KiB，不接受重复字段。编辑器的「问题」面板会显示格式错误，引擎启动时也会检查。把文件移出约定位置或在编辑器中移到回收站，下一次启动恢复原操作。

## 网页操作提示和触屏按钮

在游戏的 `begin(options)` 中声明控件。下面的例子在网页底栏放入移动、跳跃提示，并替换默认的触屏按钮。自定义控件仍然生成与键盘和手柄一样的模拟命令。Windows 和 Linux 桌面播放器无需创建网页控件。

```bid
const pad=options.game.pad;
const zh=options.game.chinese;
if (!pad.hint("A D",zh ? "移动" : "Move") ||
    !pad.hint("Space",zh ? "跳跃" : "Jump") ||
    !pad.button("left","left","◀",zh ? "向左" : "Move left") ||
    !pad.button("left","right","▶",zh ? "向右" : "Move right") ||
    !pad.button("primary","jump","⤒",zh ? "跳跃" : "Jump")) return false;
```

[Pad](../engine/ui/pad.bid) 的提示和按钮可分别覆盖。提示最多八项，空格分隔多个键名。按钮依次填写区域、操作、显示文字和无障碍标签。左侧 `left` 最多两个，右侧 `right` 加 `primary` 共四个，其中主按钮只能有一个。文字使用纯文本，按 UTF-8 计，键名行最多 48 字节，按钮图标最多 12 字节，说明最多 96 字节。

支持的操作为 `left right previous next jump fire dash guard start pause reset mute back settings aim-up aim-down`。游戏启动时读取一次。可查看[展示工程](../samples/showcase/showcase.bid)怎样让变焦按钮与天气按钮共用一行。

### 镜头和设备提示

在 `begin` 中调用 `options.game.pad.orbit()` 即可使用[子午庭](meridian.md)的镜头控制方式。拖动和滚轮转换为 `cmd.move`、`cmd.aim`，轻点转换为 `cmd.jump`。W 和上方向键调整高度。未启用此模式的项目保留原有跳跃和射击绑定。菜单打开时会清理镜头手势。回放保存量化后的按键和轴值，与触屏尺寸无关。

将 `options.game.pad` 保存在游戏对象里，在 HUD 中通过 `pad.device()` 读取最近的输入类型。返回值为 `keyboard`、`mouse`、`touch`、`playstation` 或 `gamepad`。浏览器中也可查看游戏画布的 `data-input`。手柄接入后先按一次按键，保持游戏窗口处于前台。

- 浏览器读取 Gamepad API 暴露的所有槽位，使用有输入的控制器。主机需允许访问手柄。使用 HTTPS 或本机预览。
- Linux 使用 SDL3 Gamepad。Windows 独立播放器支持四个 XInput 槽位和 Sony DualShock 4、DualSense、DualSense Edge 的原始输入。若系统将手柄映射为 Xbox，提示也可能切换成通用手柄样式。
- 标准布局将 × 映射为跳跃或确认，○ 为防御或返回，□ 为射击，△ 为暂停。R1 冲刺，L2 防御，R2 射击，Options 确认。功能取决于游戏对命令的使用。

### 双摇杆与第一人称视角

在游戏的 `begin(options)` 中调用 `options.game.pad.dual_stick()`。它选择四轴控制，原有项目无需改动。动作映射仍使用同一套 `tenon.controls.json`。

| 每步输入 | 正方向 | 键鼠 | 手柄 | 浏览器触屏 |
| --- | --- | --- | --- | --- |
| `cmd.move` | 向右平移 | A / D | 左摇杆 X | 在画面左半按下并左右拖动 |
| `cmd.aim` | 前进 | S / W | 左摇杆 Y | 同一个触点前后拖动 |
| `cmd.turn` | 向右转 | Q / E 或横移鼠标 | 右摇杆 X | 右半按下后横向拖动 |
| `cmd.pitch` | 抬头 | 垂直移动鼠标 | 右摇杆 Y | 右半按下后纵向拖动 |

四个值分别落在 −1 到 1，中心为 0。移动方向可做单位圆限幅以避免斜向加速。游戏自行设置每步最大角速度和俯仰上限。Q / E 有独立配置时优先用配置。鼠标按下拖动可调整角度，双击申请连续转向。Esc 首次释放已捕获的指针，打开菜单或离开游戏窗口也会释放。浏览器嵌入页面须允许指针锁定，拒绝时仍可按住拖动。鼠标左键仍发出 `fire`，触屏右侧拖动不会发出 `fire`，请为交互保留一个触控按钮。

左手触点跨过中线仍保持移动。右手可独立转向，第三个触点可按动作键。调试面板和 HTML 按钮覆盖的区域优先响应各自的操作。拖动一条短边会累计 30 个满幅转向步，单步输出至多 1，余量随后消耗。窗口缩放不会重复计入位移。查看脚本断点 `step` 的 `turn` 与 `pitch`，或运行 [跨端测试](../tests/portable/dual.py) 对照录制结果。

### 手柄振动

游戏可用 [Pad](../engine/ui/pad.bid) 在交互发生时请求双马达振动。示例中 `pad` 是 `begin(options)` 时保存的 `options.game.pad`。把输出放在模拟事件里，确保相同事件只处理一次。

```bid
var feedback(confirmed,paused) => {
    if (paused) pad.silence();
    else if (confirmed) pad.rumble(0.38,0.44,118);
}
```

- 前两个参数分别是低频和高频马达强度，范围 0.0 到 1.0。时长为 0 到 1000 的整数毫秒。零时长、两个强度都为零或 `pad.silence()` 都会请求停止。
- `pad.controller()` 表示当前输入来自普通手柄或 PlayStation 手柄。`pad.rumble` 返回是否接受了请求。设备可能不提供马达，浏览器也可能拒绝调用，游戏判定应独立于返回值。
- 每个显示周期保留最后一个请求，避免赶帧时连续叠加。窗口失焦、断开手柄或切换目标时停止。演示、回放和无窗口运行不向硬件发请求，振动不会写入输入带。
- Linux 使用 SDL，Windows 独立客户端使用 XInput。原始 Sony HID 通道只接收输入。网页需要浏览器向当前控制器提供 `dual-rumble`，并且游戏页面拥有焦点。桌面启动前设 `TENON_RUMBLE=0` 或在网页地址中加 `?rumble=0` 可关闭振动。
- [子午庭](../samples/meridian/panel.bid) 演示了怎样在进入对准范围时提示一次，并为失误、成功和通关选择不同的强度。

## 图集与逐帧动画

将一张从左向右排列的四帧图集放到项目 `assets/signal.png`，每帧 32 × 32 像素。示例模块在初始化时读入，游戏每次绘制时传入当前模拟步，退出时调用 `close`。

```bid
private var art=import("tenon.engine.ui.sprites");
private var ui=import("tenon.engine.ui.layout");

var Beacon() => {
    private var sheet=art.Sheet();
    private var clip=art.Strip();
    var open() => {
        const folder=import("tenon.engine.assets.library").project();
        return sheet.load(folder+"/signal.png") && clip.add(0,8) && clip.add(1,5) &&
            clip.add(2,3) && clip.add(3,9);
    }
    var draw(canvas,tick) => {
        var icon=sheet.tile(clip.frame(tick,art.pingpong),32,32);
        icon.tint=0xffce76;
        return icon.fit(canvas,ui.Box(14.0,12.0,24.0,24.0),255);
    }
    var close() => sheet.close();
}
```

`Strip.add(tile,ticks)` 为每帧单独设置持续步数。`once` 停在末帧，`loop` 从头循环，`pingpong` 往返且不重复两个端点。用整数步直接定位，暂停时保持步数不变。不要根据渲染帧数推进游戏动画。

`Sheet.create(width,height)` 可先建透明图集，再用 `put(x,y,rgb,alpha)` 填充像素。也可从 PNG 等本地图片 `load`。载入失败会保留已有图片。每张图集每边最多 8192 像素，同时可使用 256 张，合计上限为 16,777,216 像素。关闭或替换图集后，先前取得的区域失效。建议每个图集由一个对象管理，界面其他部分只持有区域。

`whole()` 取整张，`tile(index,w,h)` 按行取格，`region(x,y,w,h)` 按像素取矩形。`draw` 铺满矩形，`fit` 等比居中。默认双线性采样按透明度加权，边缘采样限制在当前区域内。像素画可以用 `smooth=false`，需要镜像时设置 `flip_x` 或 `flip_y`。

## 九宫格面板

```bid
const plate=sheet.region(0,0,32,32);
const bounds=ui.Box(20.0,18.0,138.0,28.0);
plate.panel(canvas,bounds,12,12,12,12,0.5,232);
```

四个边距依次为左、上、右、下，单位为源像素。此处每个边角以每像素 0.5 个逻辑单位绘制，中间和边线拉伸到目标尺寸。目标过小时两侧边距等比例收缩。源区域需保留至少一个像素的中心。完整用例见《逐潮》的[计时器和仪表](../samples/voyage/dials.bid)，图集由 Bid 在游戏初始化时生成。
