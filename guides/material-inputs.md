# 在游戏里改变材质图

用一道釉面的颜色和粗糙度试验规则。临时值属于已加载的材质实例。多个物体共用它时会同时变化。只想改变一件物体时，先[创建独立实例](surfaces.md#在关卡中创建材质实例)。

## 从编辑器开始

1. 用场景模板建工程。将 [Celadon.material.json](../samples/levels/Celadon.material.json) 放在 `assets/Stage.tnm` 旁边。
2. 将关卡里原有的 `Bronze` 声明改成 `entity Bronze { type=material; material_file="Celadon.material.json"; }`，保留使用它的 `Bezel`。保存并重新打开视口。
3. 进入游戏逻辑图，从「开始游戏」接一个「材质参数」。目标填 `Bezel`，选择「节点 · Glaze · R」，数值填 `0.95`。再接一个同类操作，给 `Bronze` 的「节点 · Rough」写入 `0.06`。
4. 点「模拟一帧」和「对比材质效果」。取消勾选一个通道可单独查看另一项。两项都取消就能看到原图。保存逻辑图后在游戏中运行，源材质仍保留原来的釉色。

列表只包含当前关卡里已连接到输出的 `value` 和 `color` 节点。其它分区的目标可以通过「按名称绑定节点」手动输入 `Rough` 或 `Glaze.r`，名称区分大小写。缺失的目标、类型不符或未连接的节点会被跳过。分区重新加载后，引擎会用保留的规则值重新查找目标。

对应的 `assets/tenon.logic.json` 如下。已有规则的工程可在原图中追加操作。

```json
{
  "version": 1,
  "nodes": [
    {"id":"Start","op":"event","key":"begin","next":"Warmth"},
    {"id":"Warmth","op":"surface","key":"Bezel","field":"node.Glaze.r","value":0.95,"next":"Frost"},
    {"id":"Frost","op":"surface","key":"Bronze","field":"node.Rough","value":0.06}
  ]
}
```

同一帧先切换物体绑定，再按最终材质合并写入。颜色只替换指定的线性分量。规则会把数值限制在 −1024 到 1024。请让同一个通道只受一个目标名控制，避免同时按物体名和材质名驱动同一通道。

## 用时间线改变釉色

在上述关卡中选择「添加轨道」「属性」「Bezel」「节点 · Glaze · RGB」。初始值取自当前材质。将播放头移到第 2 秒，添加关键帧，把 RGB 改成 `0.96, 0.135, 0.034`。点「应用关键帧」，再打开曲线拖动播放头。删除整组 RGB 轨道后也可单独给红色分量打关键帧。

要试用[六秒示例](../samples/timelines/Glaze.film.json)，在 `Amber` 前面加上 `entity Ceramic { type=material; material_file="Celadon.material.json"; }`，把球体 `Amber` 的材质改为 `Ceramic`。将示例另存为 `assets/Stage.film.json`。外圈和球体使用同一份源文件，两个声明可以分别控制。

```sh
tenon render --scene assets/Stage.tnm --timeline assets/Stage.film.json \
  --backend cpu --headless --quality photo --time 2 --frames 1 -o glaze.png
```

和游戏逻辑不同，影片载入时需要找到轨道里所有绑定的目标。同一个颜色节点的整组颜色和单个分量不能同时打关键帧。以网格名和材质名分别绑定也会检测到这类冲突。

## 在 Bid 里批量更新

这里的 `scene` 是已加载场景。修改后需由游戏继续正常渲染场景。编辑器预览和规则都不会把临时值存回源文件。

```bid
private var p=import("tenon.engine.render.parameters");

var enamel(scene) => {
    if (p.node_size(scene,"Bronze","Glaze")!=3) return false;
    var change=p.Inputs();
    change.rgb("Glaze",[0.95,0.294,0.251]);
    change.channel("Gold",3,0.85);
    change.scalar("Rough",0.06);
    return change.apply(scene,"Bronze");
}

var original(scene) => {
    var change=p.Inputs();
    change.restore("");
    return change.apply(scene,"Bronze");
}
```

- `node_size` 对数值、颜色和不可用节点分别返回 1、3 和 0。`node_value(scene,"Bronze","Glaze",2,0.0)` 读取绿色，找不到对应分量时返回末尾的备用值。数值用 0，红、绿、蓝用 1、2、3。
- `apply` 可以把一组修改重复应用到兼容材质。空批次、缺少目标、通道不符、非有限数或越界值都会返回 `false`，当前材质保留原值。再次使用前调用 `clear()` 可以丢弃待应用的修改。
- `restore("Glaze")` 还原一个常量，空名称还原全部。还原基准包括父材质和实例覆盖。仍在驱动该通道的规则会在下一次执行时再次写入。

## 同时改变多份材质

把[铜绿示例](../samples/timelines/Patina.film.json)保存为场景模板的 `assets/Stage.film.json`，直接在时间轴打开。金属框和底座会一起从铜色过渡到青绿、深蓝，再回到铜色。两份材质各自保留原来的金属度，颜色和粗糙度由两条曲线统一控制。

1. 在空白影片中点「添加轨道」「材质集合」。输入 `Metals`，选中 `Bronze` 和 `Ink`。带引用次数的条目代表多件物体共用的材质，选择一次就能覆盖所有引用者。
2. 点「保存集合」，选「颜色」。首帧沿用第一个选中成员的值。再点「添加轨道」「属性」「@Metals」添加粗糙度。拖动播放头可以检查两者是否同步。
3. 再次打开「材质集合」可改名、增减成员。改名会更新所有相关轨道。先移除使用它的轨道再删除集合。撤销和重做作用于影片文件，不会改写关卡和材质源文件。

```json
{
    "version": 1, "duration": 2,
    "collections": [["Metals", ["Bronze", "Ink"]]],
    "properties": [["@Metals", "roughness", [[0, 0.16, "linear"], [2, 0.7, "smooth"]]]]
}
```

集合只在本影片生效。名称以英文字母或下划线开头，可包含数字，最多 64 个字符。每组 1 到 256 个不同的材质槽，一部影片最多 128 组、4096 个成员引用，属性轨展开后最多绑定 4096 次。每个成员可以用材质声明名或物体名指定。不能让同一材质通过别名重复加入一组。

所有成员需要有同名同类型的输入。例如两份材质都连接了颜色节点 `Glaze`，即可共同使用 `node.Glaze.rgb`。不支持集合嵌套和光源。多个集合可以共用成员，但同一个材质通道只能由一条轨道驱动。对象已有切换轨时请直接引用材质声明。

## 性能和边界

每次提交会在 CPU 上重新计算受影响的贴图和渐远层。某个输出依赖多个常量时，放进一次 `apply` 可避免重复工作。相同值会复用上次结果。高度变化还会重建法线。纹理采样始终读原片，多次写入不会累积上一次烘焙的误差。

对只改颜色或标量的材质图，原生渲染器复用几何与遍历树，上传变化的贴图和渐远层。只有几何发生变化时才沿用物体先前的顶点位置，单改贴图不会再播放一次上帧的运动。

对盒子、球、圆环等内建形体，切换整份材质时，若映射方式和投影比例兼容就能保留几何并改写顶点上的材质编号。隐藏对象切换后会在重新显示时采用新材质。每个视图可追踪最近 64 次连续切换，超出后会完整提交场景。混入变换、可见性或几何修改时也会完整提交。

高分辨率贴图每帧变化时，开销随像素数增加。频繁变动的整体颜色和粗糙度可以直接用[表面参数](surfaces.md#用游戏逻辑改变材质)。游戏运行中保持图的连线、尺寸、节点类型和采样来源不变。

```sh
ctest --test-dir build -R 'surface_changes|paint_nodes|rebind|film_collections|logic_nodes|ide_graph_inputs|ide_surface$' --output-on-failure
```
