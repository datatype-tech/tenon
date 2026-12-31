# 雕刻地形、铺路和第一人称试玩

用灯塔海岛走一遍从编辑到发布的流程。已安装 SDK 时，在空目录执行以下命令。源码构建可将 `tenon` 换成 `./build/bin/tenon`。

```sh
tenon init Coast --template beacon
tenon editor Coast
```

## 制作一段海岸步道

1. 打开 `assets/Beacon.terrain.json`。滚轮改变距离，右键或 Alt 加左键环绕，中键或 Ctrl 加左键平移。没有 WebGL 2 时可在二维视图继续编辑。
2. 选「抬高」，在岸边拖出一个小丘。「压低」「平滑」「整平」「扰动」可分别调整水线、消除尖峰、做平台和增加起伏。按 Esc 放弃正在画的一笔，松开后可整体撤销。笔触按经过的距离采样。
3. 选「路径」，移动步道的控制点，按住 Shift 上下拖动调高程。道路在原始高度图上叠加。移动道路后，旧位置会露出原来的地面。清理模式只减少散布，不会把路面铲平。
4. 「涂色」改变画笔颜色的覆盖率。「密度」影响植物和石块的出现概率。可以单独隐藏水面和散布，检查被遮挡的位置。模型散布在地形工具里用蓝框代替，关卡加载时读取真实模型。
5. 保存地形，打开 `assets/Beacon.tnm`。从运行按钮旁的菜单选择「第一人称试玩关卡」，或选择「点选落点后试玩」再单击地面。选点时按 Esc 取消。试走使用场景的静态碰撞体，不执行工程的游戏脚本，也不会在关卡中写入出生点。

创建自己的地形时，在「新建地形」中选择丘陵草甸、灯塔海岛或空白平原。把资源保存到关卡旁边，在 `level` 内加入以下实体。路径相对于引用文件。

```text
entity Island { type=terrain; src="Beacon.terrain.json"; roughness=0.87; }
entity PlayerStart { pos=-0.55,0.56,12.57; rot=3,-32,0; }
entity ReturnHeight { pos=0,0.06,0; }
```

## 绘制地表材质

在右侧「地表材质层」点「添加材质层」。每层有自己的颜色、粗糙度、金属度、不透明度和覆盖遮罩。三种初始材质为红陶、湿岩和黄铜，都可以改名和调色。

1. 点材质名切到「涂色」，或从画笔栏选择「笔刷材质」。选择「基础涂色」继续使用原来的单色笔刷。
2. 设定半径、强度、柔边和目标覆盖率。目标为 100% 时按 Shift 拖动会擦除。每笔都可独立撤销或重做。
3. 用上下箭头调整覆盖顺序。显示开关保留遮罩并暂停绘制。清除遮罩保留参数，删除则同时移除参数和遮罩。
4. 在「高度与遮罩」按材质导入 R8 或 PNG，或导出原始 R8。改动网格边长会双线性重采样材质遮罩。

渲染时先按坡度混合底色，再应用基础涂色。命名材质按数组顺序覆盖，列表最上方的材质最后生效。步道覆盖全部材质层。每个单元按四角遮罩平均值乘以不透明度，在线性空间混合颜色与材质参数。

有生效的材质遮罩时，地形会使用独立的颜色和金属度／粗糙度贴图，关卡实体不能再指定 `metal_rough_map`。未覆盖区域和道路使用实体原有的金属度与粗糙度。地形独立预览的基准为 0 和 0.7，最终材质请在关卡中检查。地表材质不会改变高度、可行走区域或散布密度。

## 编辑散布规则

选中散布层，打开「规则图」。例如选「林间空地」会用缓坡、高度带和柔和噪声控制树群。点击节点编辑数值，或用输入 A 和 B 改接上游节点。新节点默认保留原有输出，选择「设为输出」才会接管最终分布。

预览图从深色到黄绿色表示 0 至 1 的权重。切换「选中节点」可以单独看一条分支。白点始终表示考虑原有密度、高度、坡度、间距和其他层之后的最终落点。「应用规则」只产生一条撤销记录。「清空」后再应用可恢复原始分布。

把以下 `filter` 放进一个散布层，就能令林木避开覆盖「湿岩」的区域。需要先创建同名地表材质层。

```json
{
  "name": "Pine",
  "style": "tree",
  "filter": {
    "nodes": [
      {"id": "Rock", "op": "material", "name": "湿岩"},
      {"id": "Soil", "op": "inverse", "a": "Rock"},
      {"id": "Patch", "op": "noise", "scale": 6, "seed": 83},
      {"id": "Trees", "op": "multiply", "a": "Soil", "b": "Patch"}
    ],
    "output": "Trees"
  }
}
```

| 节点 | 输入和范围 |
| --- | --- |
| `height`、`slope` | `low`、`high` 之间为 1，包含端点。可选 `fade` 在范围外平滑降至零。高度使用米，坡度使用度 |
| `material` | 按 `name` 读取最近顶点处的遮罩与不透明度，隐藏或未绘制为零。编辑器改名会同步引用 |
| `paint`、`trail` | 基础涂色覆盖率、整坡道路覆盖率。道路已清除的区域不会长回植被 |
| `noise` | `scale` 为 0.01 至 10000 米，`seed` 为 1 至 2147483646 的整数，与散布抽样相互独立 |
| `constant`、`inverse`、`remap` | 固定权重 `value`，取 `1 - a`，或将 `a` 在 `0 ≤ low < high ≤ 1` 内重映射到 0 至 1 |
| `multiply`、`min`、`max`、`subtract` | 对 `a` 和 `b` 相乘、取小、取大或相减，相减最低为零 |

每层最多 24 个节点。`id` 是不重复的英文标识符，最多 40 字符。声明顺序不限，未使用分支也不能有循环或无效引用。载入时会检查完整规则图，抽样仅计算输出的上游节点。每个候选位置仍固定抽取五个随机值，规则权重和原有密度相乘，共用一次概率判定。

## 试玩与录像

- WASD 移动，拖动视角或用 Q、E 转向。空格跳跃，K 冲刺，L 下蹲，R 复位。手柄及触屏支持双摇杆。
- 点选时从画面发出射线，透视相机与正交相机使用各自的投影。点到墙面会尝试附近最多 1.92 米内有站立净空的地面。没有命中或空间不足时需重新选点。
- 普通试玩优先用 `PlayerStart` 的世界位置和局部 −Z 朝向。未设置时从相机向下找地面。脚底低于 `ReturnHeight` 的世界 Y 坐标就复位。省略它时，复位线在出生点下方 64 米。
- 依次放置 `WalkTo1`、`WalkTo2` 等实体，编号连续，末尾可加 `WalkLook` 作为视线目标。按 Enter 切换自动游览，手动移动或跳跃会接管。路点用水平距离判断到达，角色仍需真实通过每个障碍。这套引导不负责绕路。
- `beacon` 模板的 [game.bid](../templates/beacon/game.bid) 可调整速度、视野和镜头起伏。`--demo` 生成与手动操作相同的输入指令。下面的十秒演示经过 8 个路点。

```sh
tenon run Coast -- --demo --headless --backend cpu --no-audio --quality live \
  --width 640 --height 360 --frames 10 --fps 1 -o Coast.png
```

## 检查地形和导航

选[通行工具](terrain-navigation.md)，在地形上点两个位置，检查上坡、水面和散布碰撞是否挡路。选“绘制时显示”可以在每笔修改后复查路线。

```sh
tenon terrain Coast/assets/Beacon.terrain.json --sample 0 0 --json
tenon assets Coast --strict
tenon navmesh Coast/assets/Beacon.tnm --floor Island --cell 0.5 \
  --radius 0.125 --height 1.9 --slope 46 -o Coast/assets/Island.tnav
tenon navmesh Coast/assets/Island.tnav --check
```

上例特意用半径 0.125 米的小型代理检查窄通道。请按真实角色调整半径和身高，默认站立角色半径 0.3 米、身高 1.8 米。烘焙与碰撞相互独立，编辑后需要重新生成导航网格。

- 地形作为单个 `xyz` 行走面，最大坡度默认 45°，显式传 0 只接受平地。网格对原始单元均匀细分，每边最多 256 格。只有四角均高于水面、两个三角形均满足坡度、通过净空和边界留空检查的格子才会保留。树干等带碰撞的散布也会挡路。
- 编辑器烘焙可读取已经打开的地形草稿。命令行读取已保存文件。提交前请保存两者，重新烘焙并检查路线。[导航指南](navigation.md)介绍代价、单向连接和查询。
- 在 Bid 中调用 `scene.terrain.sample(id,x,z)`，局部坐标返回 `[高度,nx,ny,nz]`，法线为零表示越界或无效实体。
- `Fixtures().load(space,scene.world,true)` 按原分辨率建立静态三角面，包括水下地面。显示分页与碰撞精度无关。可显式设置 `collider=terrain` 或 `collider=none`。支持平移、水平旋转、沿轴缩放和水平镜像，保持 Y 向上、水平轴正交。改动后先清除旧绑定，再重新加载。
- 水面提供外观和烘焙水位。游泳、浮力与落水事件由游戏控制。`ReturnHeight` 只控制试玩复位。

## 资源格式

[示例文件](../samples/library/landscape/Beacon.terrain.json)是 UTF-8 JSON，最多 1 MiB。最小文件为 `{"version":1}`。尺寸使用米，颜色使用线性 RGB。

| 字段 | 含义 |
| --- | --- |
| `cells` | 单边格数，8 到 256 的二次幂，默认 64。每边顶点数为格数加一 |
| `span`、`base`、`relief` | 以原点为中心的边长、零点高度、高度幅度，默认 32、0、8 |
| `pages`、`detail` | 渲染页预算和细节参数，默认 128 和 0.25，详见[分页与缝合](detail.md) |
| `heights` | 每行一个十六进制字符串，每个顶点四位。高度为 `base + (值 − 32768) × relief / 32768`。缺省为平地 |
| `paint`、`density` | 每个顶点两位十六进制，默认 0 和 255。使用 `paint` 需同时提供 `surface` |
| `surface` | `ground`、`stone`、`path`、`brush` 四色，`start` 至 `end` 指定坡面过渡的起止角度 |
| `surface.layers` | 至多三项，按底层到顶层排列。每项要求唯一的 `name`（1 到 64 个 UTF-8 字节）和线性 `color`。可选 `roughness`、`metallic`、`opacity` 为 0 到 1，默认分别为 0.7、0、1。`visible` 默认为真，`mask` 与 `paint` 编码相同，缺省为全零 |
| `water` | `height` 水位、`extent` 边长以及 `color`、`tint`、`roughness`、`metallic` |
| `trails` | 最多 8 条。每条 `points` 包含 2 到 32 个 `[x,y,z]`，闭合至少三点。`width` 为全宽，`feather` 为外侧过渡宽度，`mode` 取 `grade` 或 `clear` |
| `scatter` | 最多 16 层，各层 `name` 唯一，合计 `count` 最多 512。`style` 支持 `rock`、`tree`、`box`、`column`、带 `src` 的 `model` |

高度和各张遮罩都从负 Z 向正 Z 排行，每行从负 X 向正 X。原始高度采用小端无符号 R16，遮罩采用 R8。PNG 读取 8 位红通道。导入前将顶点数调到与图像尺寸一致。原始导出保留铺路前的数据。

路径按数组顺序用 Catmull-Rom 曲线处理。整坡模式改变高度、道路颜色和密度，清理模式仅改变密度。散布在这一步之后执行，受 `seed`、`spacing`、`low`、`high` 和 `slope` 等限制。空间不足时实际数量可少于请求数。`collider` 可选 `none`、`box`、`sphere`，树木另可设 `trunk`。

相关实现见[资源加载器](../engine/render/land/asset.bid)、[角色出生点](../engine/gameplay/entry.bid)和[试玩循环](../engine/gameplay/walkthrough.bid)。对照测试覆盖[编辑器与运行时烘焙](../tests/portable/landscape.py)和[多端录像与画面对比](../tests/portable/beacon.py)。
