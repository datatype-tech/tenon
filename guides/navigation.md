# 多层导航、路径检查与小队避让

[海岛导航示例](landscape.md)介绍单块高度场的坡度、水位、散布碰撞和净空。

格子地图沿用 `engine.navigation.grid` 和 `engine.navigation.path`。连续坐标的关卡使用 `engine.navigation.mesh`。在游戏工程内导入引擎模块时加上 `tenon.` 前缀。导航只依赖 Bid，可以在完整客户端、桌面轻量版和 Wasm 上运行。

只编辑一个高度场时，可以直接[在地形上测量路线和局部更新格子](terrain-navigation.md)。

## 制作行走面

```sh
tenon navmesh Plaza.glb --list
tenon navmesh Plaza.glb --part 0 -o assets/Plaza.tnav
tenon navmesh Gallery.glb --part 1 --space xyz -o assets/Gallery.tnav
tenon navmesh assets/Gallery.tnav --check
```

在建模软件中单独建立低面数的静态行走面。引擎应用节点世界变换，提取选中网格的三角形，写入前先用运行时加载器验证。默认的 `--space xz` 生成平面网格。`--space xyz` 保留世界高度，可把多层走廊、坡道和桥面放在同一张图中。相邻三角形要共用顶点索引，贴图或法线接缝拆开的顶点也会拆开导航连接。垂直面投影后退化，导出会报错。同一位置有多个楼层时使用三维格式。

也可以直接编写 JSON。参考 [Courtyard.tnav](../samples/levels/Courtyard.tnav)，中庭空洞两侧各有一条路。第 1 版中 `points` 每项为 `[x,z]`，`faces` 每项为 3 到 32 个顶点索引，沿严格凸多边形边界排列，顺逆时针均可。`costs` 可省略，默认每个面代价为 1，0 封闭，1 到 255 为通行权重。同一条边最多连接两个面。仅在角点接触不会连通。关卡作者需避免面重叠、断边和 T 形接缝。

## 从场景生成导航

```sh
tenon init Plaza --template scene
cd Plaza
tenon navmesh assets/Stage.tnm --floor Floor --cell 0.25 --radius 0.3 --height 1.8 -o assets/Stage.tnav
tenon navmesh assets/Stage.tnav --check
```

单个水平矩形可以沿 Y 轴旋转或镜像。平面取中心高度，箱体取上表面。默认输出保留高度的第 2 版网格。单层水平场景可加 `--space xz` 生成二维网格。命令行只创建新文件。

三个可选尺寸参数以米为单位，示例中为默认值。地面外缘向内收缩一个角色半径。烘焙器只考虑与脚底到头顶这段高度相交的静态障碍，按角色半径给障碍留出空间。已计算半径的图通常用 `width=0` 寻路，避免再用公共边长挡住短边。圆角、倾斜与部分覆盖的格子可能被保守封闭。细化 `--cell` 后可重新检查窄门。

- 盒子、立方体和倒角盒默认按盒子计算，球与圆柱按各自形状计算。其他对象默认忽略。若需排除装饰物，设置 `collider=none`。
- 可在实体上写 `collider=box`、`sphere`、`cylinder` 或 `capsule`。也适用于导入的模型和分组。可选的 `collider_size=1,1,1` 表示局部完整尺寸，三轴均为正数。`collider_offset=0,0,0` 为局部中心偏移。形状跟随实体与父级的缩放、旋转和位移。烘焙不读取渲染模型或纹理。这些字段只描述导航代理，运行时物理由游戏管理。
- 场景最多 4 MiB。格子边长为 0.01 至 1000 米，每轴最多 4096 格，总数最多 65536 格。高度和半径上限为 1000 米，高度必须为正数，半径可为零。占用完全相同的相邻行列会合并，同时保留共边关系。
- 重新生成会重新分配面编号。编辑前保留原文件，并复查按编号设置的代价、连接和开关。

## 一起烘焙楼层与坡道

在引擎源码根目录运行下面的命令。示例关卡 [Terraces.tnm](../samples/levels/Terraces.tnm) 的低台与高台相差 3 米，坡道长 5 米、水平跨度 4 米，宽度小于两侧平台。

```sh
tenon navmesh samples/levels/Terraces.tnm --floor Lower,Ramp,Upper --slope 42 --cell 0.15 -o Terraces.tnav
echo '{"start":[-4,0,0],"end":[4,3,0],"snap":0.01}' > Terraces-query.json
tenon navmesh Terraces.tnav --query Terraces-query.json
```

返回路径应长 9 米。角色从低台的中心前进 2 米到坡脚，沿斜面走 5 米，再走 2 米到达高台中心。路径中每个 `links` 值均为 −1，表示全程可以步行。用 `--slope 35` 可复现坡度超限。

- `--floor` 用逗号分隔最多 64 个不同实体。多层与斜坡要求 `--space xyz`。最大坡度 `--slope` 使用角度，范围 0 至 85，默认 0。倾斜面保留每个顶点的真实高度，盒子取朝上的局部 Y 面。允许父级变换、负缩放和斜切。所有行走面的格子数合计不超过 65536。
- 边需要在三维空间共线，并有长度大于 0.000001 米的重合段。仅接触一个角、边缘有高差或留有缝隙均不会连通。较窄的坡道可以接宽平台，烘焙器在局部补齐接缝的顶点。请将内部相交或同高重叠的地面拆到共边，避免在同一段边上接入三面。
- 上层桥面与下层通道可以投影重叠。烘焙器在坡上也按竖直方向检查身高，将其他楼层计入净空。没有相邻面的外缘按角色半径留空，覆盖到一部分的格子也会被封闭。若窄道过度收缩，可以减小 `--cell`。台阶、跳落、电梯、开关门等特殊通行规则仍要配置连接或在运行时改变代价。

## 分层行走面

[Mezzanine.tnav](../samples/levels/Mezzanine.tnav) 在 XZ 重叠位置有 0、3 和 6 米三个高度。`version` 为 2，顶点格式为 `[x,y,z]`。每个面在 XZ 中必须严格凸，顶点落在同一平面，允许的高度误差为 0.00001。弯曲桥面可拆成三角形。共享边的坡道直接连通。`links` 可以省略，用于梯子、电梯或跳落等特殊动作。

```json
{"name":"Lift","from":0,"to":6,"start":[1,1],"end":[1,1],"width":1.2,"both":true,"extra":0.5}
```

- `from` 和 `to` 是两个不同的面编号。`start` 和 `end` 为两端面内的 `[x,z]`，高度从对应面计算。`name` 为游戏动作名，`width` 是允许的最大通行宽度。`both` 默认为单向，`extra` 为非负的附加代价，默认 0。最多 8192 个连接，序号从 0 开始。
- `mesh.locate3(position,snap)` 在允许垂直误差 `snap` 内选择最近的可走面，高度差相同时取较小编号。未找到返回 -1。二维查询不会猜测三维地图中的楼层。
- `path.begin3(mesh,start,end,width,snap)` 与 `path.advance(budget)` 配合做分帧搜索。一次查完用 `path.find3(mesh,start,end,width,snap)`。端点为世界坐标 `[x,y,z]`。返回路径在坡度变化处保留折点。在每段路径中，`path.link(i)` 标记到达 `path.position(i)` 使用的连接，普通行走返回 -1。特殊段的起点是 `path.position(i-1)`。游戏负责执行跳落、攀爬、等待或播放动画。
- `mesh.enable_link(id,false)` 临时停用该连接的两个方向，修改会使旧路失效。`mesh.link_count()`、`mesh.link_name(id)` 和 `mesh.link_enabled(id)` 可用于匹配动作与开关状态。`path.cost()` 为搜索累计的通行代价，含权重与特殊动作附加代价。`path.distance()` 按实际三维路点长度累加，跨连接使用两端直线距离。
- 普通边的搜索代价为相邻面心的空间距离乘目标面权重。特殊连接计算从面心走到入口、通过连接、再走到目标面心的总距离，乘目标面权重后加上 `extra`。平滑路线在每个步行段内使用 XZ 漏斗。角色半径、头顶净空、最大坡度和可落脚范围由作者制作行走面时确定。

## 离线检查器

```sh
printf '%s\n' '{"start":[1,0,1],"end":[1,3,1],"width":0.8,"snap":0.25,"disabled":[0]}' > query.json
tenon navmesh samples/levels/Mezzanine.tnav --query query.json
tenon navmesh samples/levels/Mezzanine.tnav --route query.json -o Route.html
```

命令行 `--query` 返回 JSON，包含状态、搜索代价、距离、面序列和三维路点。`disabled` 可以省略。不可达返回 `blocked` 和空路径，输入无效则命令失败。`--route` 用于指定页面的初始查询，省略后可直接从图上选择位置。单文件 HTML 内嵌网格和编译为 WebAssembly 的同一个 Bid 寻路模块。生成页面需要 Bid、Python 3、Clang、wasm-ld 和 [WASI 工具链](portable.md)。生成后可在现代浏览器离线使用。页面含源数据，请按工程文件管理。

1. 点击「起点 A」或「终点 B」再选择导航面，或输入 X、Y、Z。用立体视图和旋转按钮区分重叠楼层。
2. 勾选 `Lift` 会从绕行坡道切换到直达路线。开关和通行宽度随「保存查询」保存。用「面代价」选择代价值，再点击目标面。设为 0 可模拟封路。
3. 在两个不同可行走面上选择起终点，点击「连接 A 和 B」，填入动作名、宽度、附加代价与方向。可撤销最近 24 次修改。「导出网格」下载含面代价和连接编辑的 TNAV 文件，原文件保留。将下载的网格放进游戏项目前用 `--check` 复核，手工修改应与自动生成的导入产物分开保存。

## 移动障碍与临时封路

在 [Courtyard.tnav](../samples/levels/Courtyard.tnav) 中从 `[1,3]` 走到 `[5,3]`，默认绕庭院上侧通行。把下列内容保存为 `Barrier.json`，然后运行 `tenon navmesh samples/levels/Courtyard.tnav --route Barrier.json -o Detour.html`。也可以在编辑器的网格视图中选择「障碍」，点击地面放置。

```json
{"start":[1,3],"end":[5,3],"obstacles":[
  {"shape":"box","center":[3,0.5,1],"size":[1.15,1,0.72],"yaw":27,"padding":0.22,"standing":1.8}
]}
```

1. 箱体会临时关闭面 1，路线改走 3、5、6、7、4。拖动编号或点击另一块地面移动障碍，底部跟随所选坡面。输入中心坐标还能测试悬空障碍。
2. 用「＋」放置第二个障碍。例如 `{"shape":"cylinder","center":[3,0.5,5],"radius":0.38,"height":1}` 会关闭面 6。此时路径不可达。移除任一障碍或撤销，检查恢复的路线。
3. 「保存查询」会保留临时障碍，导出网格时仍使用原始面代价。命令行 `--query Barrier.json` 在传入 `obstacles` 后额外返回 `obstructed`（去重的面编号）和 `tested`（逐个障碍做精确相交检查的面次数）。

中心是世界坐标 XYZ，箱体尺寸为完整宽、高、深，`yaw` 表示绕 Y 轴旋转的角度，默认 0。长度单位是米。`padding` 是角色半径，默认 0，`standing` 是角色高度，默认 1.8。圆角虚线表示水平净空。障碍底边恰好贴住头顶时可以通过。每条查询最多 64 个障碍。

```bid
private var crate=import("tenon.engine.navigation.obstacle").Obstacle();

var move(mesh,center) => crate.box(center,[1.15,1.0,0.72],27.0,0.22,1.8) &&
    mesh.move_obstacle(17,crate);
var release(mesh) => mesh.remove_obstacle(17);
```

运行时用固定编号 0 到 1023 更新或移除障碍，`mesh.affected(17)` 返回该障碍覆盖的面数，`mesh.obstructed(i)` 表示面 i 是否仍被任意障碍覆盖。上限为 1,048,576 对障碍和面。无效更新保留旧覆盖。最后一个阻挡移走时恢复最新面代价，实际通行性改变后重启状态为 `stale` 的搜索。

封闭粒度为整个凸面。需要保留箱子旁的小路时，请在烘焙时细分地面。移动障碍复用空间索引，按高度裁剪坡面，不会切割网格或生成新边。用 [运行时用例](../tests/bid/nav_obstacles.bid) 检查重叠和楼层，用 [移动基准](../tools/nav_obstacle_bench.py) 测试 4,096 格的逐格移动。

## 平面查询

```bid
private var nav=import("tenon.engine.navigation.mesh");
private var mesh=nav.Mesh();
private var path=nav.Route();

var start(file) => mesh.open(file) && path.begin(mesh,[1.0,3.0],[5.0,3.0],1.0);
var update() => {
    const state=path.advance(64);
    if (state!="found") return state;
    for (i in 0..path.length()) {
        const p=path.point(i);
        print("{double}, {double}\n",p[0],p[1]);
    }
    return state;
}
```

- 起终点均应位于可行走面内。最后一个参数是允许通过的最小公共边长。请在建模时按角色半径内缩墙边和拐角，保证中心可达。边长过滤只能剔除过窄的连接。
- `advance(n)` 每次至多扩展 n 个面，返回 `running`、`found`、`blocked`、`invalid` 或 `stale`。小图也可直接用 `path.find(mesh,start,end,width)`。查询用面心距离乘以目标面的权重选择通道，再以漏斗算法删去通道中的冗余拐点。多通道的连续空间最短路没有全局最优保证。
- `distance()` 是平滑路径长度，`cells()` 与 `cell(i)` 返回经过的面。`mesh.set(i,0)` 可模拟关门。代价变化或成功重载后重新规划，旧路径和进行中的搜索均失效。加载失败保留原网格。
- 当前单图上限为 16 MiB、262144 个顶点、131072 个面及 524288 条有向边。达到 24 个面时构建空间索引，查询按包围盒跳过无关区域。修改权重或临时封路时可复用索引。

## 局部避让

用 `tenon.engine.navigation.crowd.Crowd()` 管理同一张图上最多 2048 名角色。平面图和分层图分别建立队列。添加失败返回 -1。半径和分层角色的高度均在 (0, 1000] 内，水平速度上限在 [0, 1000] 内。下表中的 `id` 是添加成功后返回的编号。

| 动作 | 平面图 | 分层图 |
| --- | --- | --- |
| 加入角色 | `add([x,z],radius,speed)` | `add3(mesh,[x,y,z],radius,height,speed,snap)` |
| 目标转角 | `goal(id,[x,z])` | `goal3(mesh,id,[x,y,z],snap)` |
| 固定步进 | `step(mesh,dt,horizon)` | `step3(mesh,dt,horizon)` |
| 读取状态 | `position(id)`、`velocity(id)` | `position3(id)`、`velocity3(id)` |

分层坐标的 Y 是脚底。加入时在 `snap` 范围内吸附到最近的可走面。普通路段用 `goal3` 指向下一路点，脚底沿相连的坡面移动。若目标高度与这段直行路径末端的差超过 `snap`，设置失败。只关心水平目标时也可以用 `goal`。在同一水平位置的楼上和楼下角色，只要垂直范围分离就可独立穿行。

```bid
private var nav=import("tenon.engine.navigation.mesh");
private var mesh=nav.Mesh();
private var group=import("tenon.engine.navigation.crowd").Crowd();
var start(file) => {
    if (!mesh.open(file)) return false;
    const id=group.add3(mesh,[1.0,0.0,1.0],0.24,1.7,2.0,0.1);
    return id>=0 && group.goal3(mesh,id,[7.0,3.0,1.0],0.01);
}
var update() => group.step3(mesh,1.0/60.0,0.8);
```

用 [Mezzanine](../samples/levels/Mezzanine.tnav) 运行该示例，角色经坡道到达上层。升降机、跳落等特殊动作交给游戏播放。走到入口，等动作完成后调用 `group.cross(mesh,id,path.link(i))`。引擎校验当前位置、方向、开关、直径和落点是否被占用。成功后落地并清零速度和目标，失败时保持原位。中途的跳跃轨迹和动态障碍由游戏管理。

`dt` 是大于 0 且最多 0.25 秒的逻辑步长，`horizon` 是从 `dt` 到 10 秒的预测窗口。先从同一帧的位置计算意向速度，再对邻居采样方向和速度。每一步检查移动全程，包含经过多段坡面时的高度范围。有碰撞风险的角色停止并重新检查邻居。封闭角色脚下的楼层会使整步失败，不会切换到另一楼层。用 `proximity_tests()` 取最近一步的粗筛候选数，监控拥堵程度。

[性能与复现](performance.md#bid-人群避让)给出了三种密度下的单线程时延。速度或半径极大的角色会扩大搜索范围。人群集中在同一点时检查成本仍可能接近平方增长。单行通道、交汇口和电梯前宜安排排队、让行或重新寻路。

另见[分层避让与落点占用](../tests/bid/crowd_floors.bid)、[迎面避让与容量边界](../tests/bid/crowd.bid)、[多层与连接](../tests/bid/nav_layers.bid)、[空间索引](../tests/bid/nav_index.bid)、[离线检查页](../tests/portable/nav_inspector.py)、[路径与封路](../tests/bid/navmesh.bid)、[导出验证](../tests/cli/navmesh.py)和[跨端运行](../tests/portable/gameplay.bid)。

## 视线、警戒和听觉

`engine.navigation.perception` 在固定步中使用[物理空间](first-person.md)判断遮挡，不读取渲染像素，可以和多人服务器或确定性输入回放一起运行。每个观察者与目标组合保存独立的 `Sight`，目标切换时调用 `clear()`。

```bid
private var sight=import("tenon.engine.navigation.perception").Sight();

private var scan(space,eye,direction,actor,dt) => {
    const gain=actor.crouching ? 0.42 : 1.0;
    const body=actor.body;
    if (!sight.watch(space,eye,direction,body.foot,body.height,gain,dt)) return false;
    if (sight.spotted) print("Contact\n");
    if (sight.lost) print("Resume patrol\n");
    return true;
}
```

- `aperture` 是整个视锥角，单位度。默认 60°、`reach` 12 米。观察者指向不必归一化。默认只查询静态物件，`layer=-1` 也检查运动层，注意让观察起点避开观察者自身的碰撞体。
- 先检查距离和角度，再对身体高度 16%、60%、92% 的三个点检查遮挡。脚、躯干、头部的视野贡献为 15%、45%、40%。`coverage` 表示可见比例，`gain` 允许按姿态或光照衰减。暂停侦察可传 0，计时仍推进。
- `alert` 从 0 累积到 1。默认完全可见时 `acquire` 需要 0.8 秒，失去视线后 `forget` 用 1.25 秒衰减到零。锁定状态 `tracking` 在记忆期内仍然保持，`spotted` 和 `lost` 各只在转换的那个固定步为真。
- `last` 保存最后看到或听到的世界位置，`remaining` 默认从 `memory` 的 3 秒递减。搜索时走向这个位置，可以用 `hear(space,ear,source,radius)` 注入声音事件。实墙后的有效听距缩短至三分之一，声音不会触发视觉锁定或覆盖已锁定目标。
- 只需判定一段视线时，使用模块函数 `visible(space,from,to,layer)`。碰撞位置距目标不足 0.1 毫米时视为到达目标。更多边界条件见[两套物理后端的回归](../tests/bid/perception.bid)。
