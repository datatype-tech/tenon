# 游戏脚本检查点

游戏运行时可以在固定逻辑步结束时观察变量或暂停。完整版 Linux、桌面轻量版和网页端使用同一套 Bid 条件判断。未指定条件时关闭，游戏开发者决定在哪些位置公开哪些值。

在 [Tenon Editor](ide.md) 中点击检查点旁的圆点或按 F9 设置断点，Shift F9 切换到观察。子午庭的 `game/meridian.bid` 包含 `alignment` 点，示例条件为 `alignment:tick==3`。点击快照的名字可以在游戏和代码分栏中查看命中位置。修改条件后重新启动试玩。

## 语句单步

在本机 SDK 打开的工程中还可以[直接设置 Bid 语句断点](ide.md#本机源码断点)。F10 执行到下一个可停位置，可进入被调用的工程函数和闭包。F6 继续。F7 保留给逻辑帧单步。显式检查点和语句断点互相独立，遇到可同时使用的行时，Alt F9 直接打开语句断点设置。

- 调试器识别花括号函数体内的完整语句。支持嵌套块和循环、同一行多个语句，以及闭包。将光标放在同一行的目标语句上，再按 Alt F9。单行无花括号分支可停在外层条件。若要停在分支内部，请加花括号。表达式函数体、对象声明、模块初始化、SDK 和原生函数内部没有语句断点。
- 每次编译最多覆盖 16384 条工程语句、128 个断点，每处最多 12 个标量。每项仅能选择一个变量或字段链。方法调用和下标表达式不会被调试器执行。可直接读取整数、浮点、布尔和字符串。超出 JavaScript 精确整数范围的整数保留为十进制文本。长字符串仅传前 1024 个 UTF-8 字节。变量类型和可见性服从 Bid 编译器。单步进入未配置观察变量的行时只报告位置。
- 编辑器按行尾归一后的 UTF-8 源码摘要核对插入点。临时副本由原版 Bid 编译器生成 WebAssembly，使用 Asyncify 保存和恢复调用栈。`build/web-debug` 和 `build/web` 分离。源码调试有额外调用成本，性能验收使用无断点的发布包。
- 断点设在命中语句之前，画面保留上一份已呈现帧。若第一帧提交前就暂停，游戏窗口仍显示加载状态。继续后清空暂停期间的计时积压。独立打开页面没有编辑器连接时，语句调试自动禁用。

## 快速验证

```sh
tenon play --break 'step:tick==60'
tenon play --demo --headless --frames 90 --watch 'step:tick>=40' --trace Input.json -o Frame.png
tenon frames Input.json -o Input.html
tenon init Lantern
tenon run Lantern --target linux-live -- --demo --break 'lantern:height>0.5'
```

在新建的 starter 网页游戏地址后加上 `?demo=1&debug=1&break=lantern%3Aheight%3E0.5`。游戏在灯笼第一次跃过指定高度时停住。用“单步”前进一次，再点“继续”。切换到观察模式可用 `?demo=1&debug=1&watch=lantern`。URL 中的比较符、引号、中文等请用标准 URL 编码。

- `--watch` 仅记录，`--break` 在首次命中后暂停，继续后保留观察。同一次启动选择一条规则。无窗口运行会标记命中并继续，适合离线记录和构建任务。
- 桌面端按 F6 继续或冻结，F7 前进一步，网页可使用触控按钮。暂停会截断尚未执行的逻辑步批次，未消费的输入仍由游戏后续更新处理。GPU 仍在完成本帧时网页显示等待提示。
- 静态标签 `step` 适用于所有使用游戏循环的工程，可查看 `move`、`aim`、`jump`、`fire`、`ui` 和 `bits`。标签和字段名仅含 ASCII 字母、数字、句点、下划线或连字符，最多 80 字节。整个条件最多 256 字节。
- `点名:字段>=值` 检查一个 JSON 标量字段。数字可用 `>`、`<`、`>=`、`<=`、`==` 和 `!=`，布尔和字符串支持等于与不等于，例如 `'actor:level=="起点"'`。缺失字段或类型不匹配不会命中。保留的 `tick` 代表从 1 开始的逻辑步编号，接管录制时包含之前已恢复的步数。重建旧进度时停用检查点。

## 自定义检查点

在 `Game.step` 或它调用的游戏函数内加入以下代码，`35` 表示开发者填写的源码行号，填 0 可省略。先调用 `tracking` 可以避免关闭调试时分配 JSON。条件命中后仍会执行本次逻辑步剩余的代码。

```bid
private var debug=import("tenon.engine.debug.script");
private var json=import("std.json");

var observe(hp,level) => {
    if (debug.tracking("actor")) {
        debug.mark("actor","actor.bid",35,json.object()
            .put("hp",json.from_integer(hp))
            .put("level",json.from_string(level)));
    }
}
```

每步保留第一条满足条件的记录。每条包含字段在内最多 4096 个 UTF-8 字节。数据过大时 `mark` 返回 false。只记录允许出现在开发日志中的内容。请勿根据调试器是否开启改变游戏逻辑。

## 对照画面与变量

桌面控制台输出以 `TENON_SCRIPT ` 开头的 JSON。配合 `--trace` 使用时，`tenon.script` 类别的瞬时事件不会计入 CPU 阶段耗时。网页调试面板可导出最近 240 条命中及最近 240 帧。用 [tenon frames](debugging.md#离线比较两次运行) 打开导出的 JSON，选择对应帧。若一帧有多条记录，面板优先显示触发暂停的快照，否则显示最后一条。完整字段在原始 JSON 中。

这是协作式逻辑步调试。源码位置由游戏代码提供，检查点不会在表达式中间挂起，也不允许从命令行运行代码或改写变量。帧冻结、像素检查等仍可独立使用。测试覆盖[条件解析](../tests/bid/scripts.bid)、[原生客户端与回放](../tests/cli/scripts.py)、[桌面按键](../tests/portable/script_keys.py)与[网页多步恢复](../tests/portable/debug.mjs)。
