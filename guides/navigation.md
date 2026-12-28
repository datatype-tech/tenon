# 平面导航与小队避让

格子地图沿用 `engine.navigation.grid` 和 `engine.navigation.path`。连续坐标的关卡使用 `engine.navigation.mesh`。在游戏工程内导入引擎模块时加上 `tenon.` 前缀。导航只依赖 Bid，可以在完整客户端、桌面轻量版和 Wasm 上运行。

## 制作行走面

```sh
tenon navmesh Plaza.glb --list
tenon navmesh Plaza.glb --part 0 -o assets/Plaza.tnav
```

在建模软件中单独建立低面数的静态行走面。引擎应用节点世界变换，提取选中网格的三角形并投影到 XZ，写入前先用运行时加载器验证。相邻三角形要共用顶点索引，贴图或法线接缝拆开的顶点也会拆开导航连接。垂直面投影后退化，导出会报错。只选取一个楼层，楼上楼下可分别导出。

也可以直接编写 JSON。参考 [Courtyard.tnav](../samples/levels/Courtyard.tnav)，中庭空洞两侧各有一条路。第 1 版中 `points` 每项为 `[x,z]`，`faces` 每项为 3 到 32 个顶点索引，沿严格凸多边形边界排列，顺逆时针均可。`costs` 可省略，默认每个面代价为 1，0 封闭，1 到 255 为通行权重。同一条边最多连接两个面。仅在角点接触不会连通。关卡作者需避免面重叠、断边和 T 形接缝。

## 查询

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
- 当前单图上限为 16 MiB、262144 个顶点、131072 个面及 524288 条有向边。定位端点需要遍历面。大关卡可分区管理。

## 局部避让

`tenon.engine.navigation.crowd.Crowd()` 为同一张图上的小队采样速度。用 `add([x,z],radius,max_speed)` 加入互不重叠的角色，返回编号，失败为 -1。用 `goal(id,point)` 指向下一个转角，`step(mesh,1.0/60.0,0.8)` 前进一帧并预测未来 0.8 秒的冲突。`position(id)` 和 `velocity(id)` 可驱动移动、朝向和动画。

所有角色先计算意向速度，再提交位置。将穿过封闭面的速度会被排除，同一步仍有碰撞风险的角色会停止。支持最多 128 名角色，邻居检查成本随人数平方增长。拥挤的单行通道可能需要让行、排队或重新寻路。移动目标、跨层连接、动态障碍物更新及最终物理碰撞由游戏管理。

参见[路径与封路测试](../tests/bid/navmesh.bid)、[迎面避让](../tests/bid/crowd.bid)、[导出验证](../tests/cli/navmesh.py)和[跨端运行](../tests/portable/gameplay.bid)。
