# 跨区域预取与场景切换

适合步行穿过街区、室内外过渡、竞速路线等能将世界分成多个独立关卡的游戏。引擎沿角色速度预读下一区域的模型、贴图、HDR 和烘焙光照。到达新区域时读完文件，再用正常的 TML 加载器创建场景。未完成或解析失败时保留上一份可绘制场景。

## 定义和构建

在工程的 `assets/Zones.json` 中配置圆形区域，单位与游戏中的世界坐标一致。关卡与资源路径都相对于这份表所在的目录。

```json
{
  "version": 1,
  "budget_kib": 32768,
  "blocks": 4,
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
- `budget_kib` 限制编码文件占用，范围 64–524288。各区域必须能单独放入预算。每次调用最多发起 `blocks` 次块读取，范围 1–256，每块至多 64 KiB。先加载当前区域，再固定预算允许的预取文件，优先回收最久未使用的文件。最多 1024 个区域和 8192 个不同文件。
- `world.metric(0..7)` 依次是已分配的编码字节数、预算、累计读取字节数、累计淘汰文件数、待完成文件数、因空间不足推迟的预取次数、本轮块读取次数和登记文件数。可在[帧分析器](studio.md)查看网页和桌面记录中的区域指标。

该预算不含解码后图集、渲染场景和显存。场景切换前后短时间内会同时拥有两份场景，图像解码、网格导入和光追加速结构生成仍需测量主线程延迟。当前区域切换以整关卡为单位。TVT 可以在进入后逐层升级，连续地形仍需单独处理分区拼接。参考[跨端示例](../tests/portable/regions.bid)、[原生边界测试](../tests/bid/regions.bid)和[打包测试](../tests/portable/regions.py)。
