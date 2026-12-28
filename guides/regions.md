# 大世界分区、跨区预取与场景切换

可以用独立关卡表示室内外过渡，也可以把走廊、路面或建筑作为子关卡，拼成同时可见的街区。引擎沿角色速度预读下一区域的模型、贴图、HDR 和烘焙光照。可以在当前区域仍然可见时，分多帧创建下一个场景。未完成或解析失败时保留上一份可绘制场景。

## 定义和构建

在工程的 `assets/Zones.json` 中配置圆形区域，单位与游戏中的世界坐标一致。关卡与资源路径都相对于这份表所在的目录。

```json
{
  "version": 1,
  "budget_kib": 32768,
  "blocks": 4,
  "prepare": 8,
  "prepare_ms": 2.5,
  "lookahead": 2,
  "regions": [
    {"name":"West","level":"West.tnm","x":0,"z":0,"radius":60},
    {"name":"Town","level":"Town.tnm","x":100,"z":0,"radius":60}
  ]
}
```

在关卡保存后重新生成运行时清单。文件名可以按项目修改。

```sh
T=./build/bin/tenon
$T assets River --world River/assets/Zones.json -o River/assets/River.tnw
$T assets River --strict -o River-report.html
```

- 生成器沿 [资源引用](prefabs.md) 递归收集关卡、模型的外部缓冲和图片，写入每个区域的 `files`。也可以手工维护版本 1 的 `.tnw`。名称要唯一，路径用正斜杠，只允许表所在的目录及其子目录。支持小写扩展名 `.gltf`、`.glb`、`.bin`、`.png`、`.jpg`、`.jpeg`、`.hdr`、`.tgi`。TML 始终内嵌。TVG 模型继续走[几何分页](virtual-mesh.md)，TVT 贴图按[清晰度分层读取](mip-streaming.md)。
- 要从便携游戏的初始包中移出这些资源，在工程根目录的 `tenon.stream` 中新增一行 `world assets/River.tnw`。可以与多行 TVG 和 TVT 文件路径并用，这两种资源不计入区域的整文件预算。列入区域表的外置文件要在区域激活时使用，启动界面或其他直接访问它们的关卡应使用独立的常驻资源。未列入外置清单的文件保持内嵌。
- 目录版导出会生成 `pages/*.tpg`，连同游戏一起部署。块按内容去重。网页走与 TVG 相同的有限请求队列、校验和重试逻辑。单 HTML 含全部块，重放不需联网。Linux 完整版分段读取原始文件。

## 让相邻区块同时可见

将全局相机、天空和主要光源放进 Base.tnm。把一段走廊做成独立的 Tile.tnm，在配置里给每个实例指定位置和包围半径。以下配置以米为单位，走廊沿 X 轴排列，每节长 10 米。

```json
{
  "version": 1, "blocks": 4, "prepare": 6, "margin": 1,
  "regions": [
    {"name":"West","level":"Base.tnm","x":0,"radius":5.5},
    {"name":"East","level":"Base.tnm","x":10,"radius":5.5}
  ],
  "tiles": [
    {"name":"Left","level":"Tile.tnm","pos":[-5,0,0],"radius":5.5},
    {"name":"Middle","level":"Tile.tnm","pos":[5,0,0],"radius":5.5},
    {"name":"Right","level":"Tile.tnm","pos":[15,0,0],"radius":5.5}
  ]
}
```

运行上面的 `--world` 命令。生成器在水平面上比较中心距离与两个半径加上 `margin` 的总和。西区会装入 Left、Middle，东区会装入 Middle、Right。相邻两区里 Middle 的位置相同。门窗、墙体、阴影和反射都能在同一次光追中出现。适当扩大边缘范围，避免视线远端突然出现建筑。大范围地形的顶点缝合仍由游戏处理。

同一实例可指定近景和远景两份关卡。示例见[《林廊》](cloister.md)。

```json
{"name":"Span","level":"Bay.tnm","pos":[0,0,-12],"radius":2.7,"far":"Distant.tnm","far_radius":38}
```

`far` 和 `far_radius` 必须同时提供，外圈大于近景半径。生成器先从水平距离减去区域半径和 `margin`，结果不超过 `radius` 时用近景，介于两圈时用远景，超过外圈时移除该实例。每区只加载一份，保留相同位置和命名空间。两份素材由开发者制作，切换以区域为单位。建议用原位对齐的简模保留屋顶、立柱和遮挡轮廓。

- `tiles` 是创作配置，可列出最多 4096 个区块。`margin` 默认为 0，单位同坐标。也能在单个区域中写 `layers` 数组，成员包含 `name`、`level` 与可选的 `pos`，无须写半径。手动层与相交区块合计每区最多 64 个。生成的 .tnw 只含最终的 `layers`，文件依赖去重后按区核对预算。
- 名称遵循 TML 标识符规则，不能为 Game 或包含双下划线。子关卡保留自身的相对资源目录，独立定义材质。引擎创建同名父组，将其内部的 Lamp 命名为 `Middle__Lamp`，同步修改本地材质名与指向本地实体的 `$Lamp` 属性引用。可用 `world.layer_count(index)` 查询层数。
- 区域切换会替换整份场景。共享的原始文件可以命中缓存，模型实例在同一场景内共享几何。两个场景各有自己的解码结果。移动角色、已开门等游戏状态应保存在场景外，在 `world.changed` 时按名称重新取得句柄并恢复状态。
- 从工作台「资源引用」或导出的 HTML 中选择 .tnw，切换两个区域对比可复用文件和新增读块。点击子关卡可以查看它的依赖。图中按当前区域文件仍在缓存、目标区其他文件尚未载入估算。实际帧时间还包括解码、联网和设备工作。

参考[跨区回归](../tests/bid/layers.bid)和[清单校验、资源搬迁与分区图](../tests/cli/layers.py)。

## 驱动游戏

下面是游戏对象中的用法。首个区域还未激活时，游戏可继续渲染常驻加载场景。关卡切换会释放上一份场景的资源，角色状态、任务和存档等持久状态应由游戏保存。

```bid
private var world=import("tenon.engine.assets.regions").World();

var begin(options) => world.open(import("tenon.engine.assets.library").project()+"/River.tnw");
var draw(id,capture) => {
    const status=world.tick(player.x,player.z,player.vx,player.vz);
    if (status<0) import("std.io").write_error(world.error+"\n");
    if (!world.ready()) return capture.render(id,loading);
    if (world.changed) enter(world.name(world.current));
    return capture.render(id,world.scene);
}
var end(ok) => { world.close(); return true; }
```

- `tick(x,z,vx,vz)` 使用平面坐标和每秒速度。在重叠区优先最近的中心，并给当前区域保留滞后范围。预测位置为当前位置加上速度乘以 `lookahead` 秒，取值 0–60。也可以用 `advance(target,next)` 手工指定从零开始的区域序号，传入 -1 表示没有目标或不预取。
- 返回 1 表示目标关卡已激活，0 表示尚在等待或在区域外，-1 表示读取或解析错误。HTTP 失败时下载队列自行重试，此时可能持续返回 0。`changed` 只在切换帧为真。`warmed` 表示当轮预测文件已就绪。跨区共用文件只缓存一份。
- Web 端第一次缺块时可以提交同一文件后续块的预取提示。网络队列与其他流送任务共享，最多 4 个并发请求，另排队 12 个摘要。Wasm 内存增长不影响等待队列。载入游戏数据仍需检查块长度和校验值。单文件 HTML 直接读取内嵌块。
- `budget_kib` 限制编码文件占用，范围 64–524288。各区域必须能单独放入预算。每次调用最多发起 `blocks` 次块读取，范围 1–256，每块至多 64 KiB。先加载当前区域，再固定预算允许的预取文件，优先回收最久未使用的文件。最多 1024 个区域和 8192 个不同文件。
- `world.metric(0..7)` 依次是已分配的编码字节数、预算、累计读取字节数、累计淘汰文件数、待完成文件数、因空间不足推迟的预取次数、本轮块读取次数和登记文件数。可在[帧分析器](studio.md)查看网页和桌面记录中的区域指标。

## 提前解码候选场景

设置 `prepare` 为 1–1024，每帧最多处理这么多条 TML 实体声明。启动时也按这个上限推进，要准备一个常驻的加载画面。省略或设为 0 保留原有行为，提前读取文件，到达时一次性创建场景。可选的 `prepare_ms` 限制每帧准备耗时，取值 0–1000，默认 0 关闭。它只在读完关卡文本和处理完每条声明时检查时间。每个额外子关卡的解析消耗一个工作名额，声明总数在子关卡解析完成后确定。TML 解析、单个模型及其子节点、单个材质的解码各自不可中断，大资源可改用 TVG 或 TVT。若需要按输入严格复现帧序，关闭时间限制并固定资源读取条件。

启用后，引擎优先准备脚下的区域。脚下的区域激活后，再为预测方向保留一份候选场景。原始文件可从缓存淘汰，已经解码的场景仍然可以渲染。这样相邻区域的文件大小之和可以超过预算。预测方向在进入前变化会释放旧候选，进入尚未完成的候选会接着处理剩余声明。进入已准备好的区域只移交场景，第一帧提交几何、上传纹理和生成光追加速结构仍需时间。游戏要等到 `changed` 后再绑定该场景里的角色和灯光。

- `preparing()` 返回候选区域编号，没有候选返回 -1。`warmed` 只表示预测文件可用，`prepared()` 表示预测场景已完成解码。
- `preparation_error()` 返回准备过程中遇到的问题。预测失败不打断当前场景。关卡解析或导入失败后保留诊断，切换目标或调用 `retry()` 可以重新解析。网络读块失败沿用请求队列的重试机制。
- `metric(8..15)` 依次为本轮处理的声明数、已处理的声明数、声明总数、候选已准备好、累计直接切换数、累计取消次数、累计导入失败数和本轮准备耗时（微秒）。帧报告也显示这些指标。耗时包含读块、解码和取消，不包含释放旧场景和绘制。

编码预算不含两个场景的解码后图集、顶点数据和显存。TVT 可以在进入后逐层升级。参考[分帧与掉头测试](../tests/bid/stage.bid)、[跨端示例](../tests/portable/regions.bid)、[原生边界测试](../tests/bid/regions.bid)和[打包测试](../tests/portable/regions.py)。
