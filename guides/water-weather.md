# 水体、喷溅与天气

完整 Linux 运行时内置五个可定位到指定时间的示例。以下命令在源码根目录执行，安装 SDK 后将 `./build/bin/tenon` 换成 `./bin/tenon`。

```sh
T=./build/bin/tenon
$T render --scene ocean --time 0.52 --weather sunset --wind 8 --backend cpu --quality live --gi probes --lod 0 --resolution 1080p -o shots/sea.png
$T render --scene ocean --time 1.17 --weather storm --backend cpu --quality live --gi probes -o shots/storm.png
$T render --scene river --time 1.4 --backend cpu --quality live -o shots/river.png
$T render --scene falls --time 0.82 --backend cpu --quality live -o shots/falls.png
$T render --scene burst --time 0.22 --backend cpu --quality live -o shots/burst.png
$T render --scene ichor --time 0.245 --backend cpu --quality live -o shots/ichor.png
```

`--time` 的单位为秒。用 `--frames 72 --fps 24 --sequence shots/flow` 导出三秒序列。测量开销时去掉 `--sequence`，加 `--profile`，把渲染和写盘分开。先用 `--lod 2 --width 384 --height 216` 对比构图，近景成片可换 `--lod 0`。

## 海面与船

[Ocean](../engine/fluid/ocean.bid) 叠加七组有方向的 Gerstner 波，按重力和波数计算传播速度。顶点包含水平位移。解析导数给出法线，网格越稀疏，短波贡献越小。近海网格在相机方向上分配更多顶点。自定义波谱用 `wave(波长,振幅,方向角,波峰系数,相位)` 逐项添加。累计陡度达到 0.98 会拒绝该波，避免水面翻折。

在游戏中给浮标定位时，以世界水平坐标查询 `buoy`，返回位置和法线的六个分量。船身用 [Hull](../engine/fluid/buoy.bid) 采样艏、艉和两舷，得到平移、俯仰与横滚。下列示例在新建游戏工程中运行，直接从引擎源码调用时去掉导入路径的 `tenon.` 前缀。

```bid
var main() => {
    var waves=import("tenon.engine.fluid.ocean").Spectrum();
    var ship=import("tenon.engine.fluid.buoy").Hull();
    ship.length=2.4;
    ship.beam=0.79;
    ship.draft=0.04;
    if (!waves.ocean(8.0) || !ship.sample(waves,1.8,-2.0,90.0,0.52)) return 1;
    print("height {double}, up {double}\n",ship.center[1],ship.normal[1]);
    return 0;
}
```

`ship.transform(scale)` 返回行优先的 3×4 矩阵。示例 [Ketch](../samples/waters/rigging.bid) 让船、桅杆和帆共用这套变换，并在船后生成尾浪。这里是给定水平航迹的水线拟合，船体排水和远海波谱没有双向求解。

## 河流、瀑布和局部交互

- [Channel](../engine/fluid/channel.bid) 沿河道控制点布置网格。河岸形状与水面共用同一条路径，可在 [valley.bid](../samples/waters/valley.bid) 调整。水流扰动受河宽、时间和瀑布落点影响。
- [Basin](../engine/fluid/ripples.bid) 用交错网格计算线性浅水波。先调用 `build(nx,nz,格距,水深)`，然后用 `depth(x,z,0.0)` 设置干岸，向 `splash(x,z,半径,强度)` 传入网格坐标。每步执行 `tick(dt)`，采样 `level` 和 `foam`。扰动注入通量，封闭边界内保持净水量。时间步过大时内部自动拆分，超过 4096 个子步返回失败。
- [Falls](../engine/fluid/falls.bid) 从崖缘初速度和重力求下落路径。多条水幕各有相位、宽度和出水速度。落水点驱动下游扰动，飞沫按风速偏移，雾羽按场景深度遮挡。
- [Water](../engine/fluid/water.bid) 在重建前处理深度、反射、折射、吸收、泡沫及高光，保留主表面运动向量、法线与物体编号。轻量 GL 播放器的反射/折射使用屏幕空间近似，详见[平台差异](portable.md)。

## 黏稠液体与爆浆

[burst.bid](../samples/waters/burst.bid) 演示两套参数。`burst` 是橙色喷浆，`ichor` 是绿色黏液，增加了黏度、凝聚力、附着残迹和小液滴。后者表现浊蚀的视觉效果，场景碰撞体不会被溶解。

1. 用 [Volume](../engine/fluid/volume.bid) 的 `build(lo,hi,h)` 建立模拟盒与邻域半径，添加静态碰撞体。通过 `spawn(p,v)` 或 [Jet](../engine/fluid/jet.bid) 注入粒子。每个体积最多 8192 个粒子，最多缓存 50 万对近邻。
2. 按固定的 120 Hz 发射并求解。每对粒子只访问一次，成对施加压力、近程排斥和黏性位移。用 `viscosity`、`cohesion`、`friction` 调节拉丝、聚团和铺展。
3. 调用 [Skin](../engine/fluid/skin.bid) 的 `build(lo,hi,spacing,support)`，支撑半径需为网格间距的 1.45 到 16 倍。设置 `floor` 和 `flatness` 控制贴地扁平度。每次绘制先清空本帧的 `scene.geometry.transient`，再用 `emit(batch,volume,dt)` 获取分段编号，绑定到 `transient` 实体的 `part` 属性。多个液体分段共用同一批次时只在最开始清空。
4. 密度网格只重置上次触及的节点。8 个角点决定穿过等值面的边，表面网格共享顶点。拓扑改变时按局部速度回推上一帧位置，避免把不相关的液滴连在一起。跳转到不连续时间时传入零间隔并重置历史。

示例每 3.2 秒重复一次。`--once` 保持末帧。间距 0.061、0.077、0.094 分别对应 `--lod 0`、`1`、`2`。网格间距减半会大幅增加候选节点数，先缩小模拟包围盒再提高精度。

## 天气与风

`--weather` 接受 `auto`、`off`、`clear`、`sunset`、`cloudy`、`rain`、`storm`、`snow`、`fog`。`auto` 使用场景默认值。`off` 关闭大气处理，海面和布料仍可单独运动。浮云、降雨、积湿、雪、远雾和闪电由模拟时间驱动，暂停时不会继续扫过画面。

`--wind` 以米每秒指定 0 到 85 的风速。省略时，暴风为 14，降雪为 1.7，阴天、雨、雾为 6，其余为 8。风压和波幅在强风下有限幅。相同设置也可用于 `--scene wind --clip Salute` 观察旗帜、披风和毛发。

## 用《逐潮》联调

```sh
./build/bin/tenon play --game voyage --intro --save-dir saves/harbor
./build/bin/tenon play --game voyage --headless --demo --intro --backend cpu --width 320 --height 180 --fps 60 --frames 1440 --record shots/harbor.tnr -o shots/finish.png
```

在 36 秒内依次通过五对航标。A/D 转向，空格蓄满后加速，J 制动，K 切天气，P 暂停，R 重开。按住 L 时，自动领航沿避开礁石的路径前进，手动转向可接管。右侧海图显示目标和路线。F2 打开设置。工程模板 `voyage` 包含可编辑的四秒[开场动画](cinematics.md)，用于 Web、Windows 和 Linux 的构建方式见[发布指南](portable.md)。

还可在标题页选“联络灯塔”，从电台预报选雷雨或黄昏出港。用 `assets/Harbor.json` 改写分支和触发的天气事件，详见[互动对白](cinematics.md#互动对白与字幕)。

## 夜间大气

在场景中启用 `scene.atmosphere.enabled` 后可设置 `center`、`wind`、`parallax`、`start` 和 `bloom`。完整运行时用相机位置偏移夜空，按深度叠加雾，最后在低分辨率执行分离式辉光滤波。可通过 `scene.atmosphere.parallel=false` 单独切回 Bid 参考实现。户外天气与水面的并行开关为 `capture.weather.parallel`，二者独立。轻量播放器使用自己的天空实现。

## 昼夜和空气散射

```sh
T=./build/bin/tenon
$T render --scene ocean --hour 5.05 --time 0.65 --quality live --backend cpu --bloom 0.24 -o build/watch.png
$T render --scene river --hour 10 --day-length 60 --latitude 48 --declination 18 --north 20 \
  --weather fog --fog 0.045 --time 7.2 --quality live --backend cpu -o build/river-light.png
$T render --scene ocean --timeline samples/timelines/BlueHour.json --time 13.26 --no-hud \
  --lod 0 --quality live --backend cpu --gi radiance --supersample 2 --resolution 1080p -o build/moonlight.png
```

`--hour` 是 0 到 24 的当地太阳时。默认保持场景原有照明。`--day-length` 表示一天经过的真实秒数，不填则固定时刻。纬度和赤纬范围为 −90 到 90 度。默认纬度 36 度、赤纬 0 度。`--north 0` 将北方设为 −Z，东为 +X，角度绕 +Y 旋转，默认 −112 度让海洋场景朝向日落。没有自动时区换算或地理定位。太阳高度与时角、纬度和赤纬相关，夜间使用反向满月和程序化星空，月相与星座未按历法计算。

Bid 游戏设置 `capture.weather.day.hour`、`.period`、`.latitude`、`.declination`、`.heading`，每次绘制用 `capture.weather.time` 的绝对秒数采样。第一个可见方向光的峰值决定日光功率，没有方向光时临时添加一个。其余方向光随天光变暗。调光只作用于本次提交。用 `scene.sunlit(material)` 让模拟环境反光的自发光材质也随天色变化。真正的灯、火焰和窗光可直接保留。自动天气会用晴空替换预设日落，仍可以指定雷暴、雨、雪或雾。

把点光或半锥角小于 90 度的聚光灯设置为体积光。下面的第一个参数是加入灯之前的光源索引，第二个是散射倍率，范围 0 到 64，最后一个参数控制是否仅在启用昼夜系统的夜间点亮。

```bid
const index=scene.lights.length();
scene.light(2,[-2.0,1.0,0.0],[1.0,0.0,0.0],[268.0,82.0,17.0],8.0,0.19,4.6,9.0);
scene.lights.scattering(index,5.0,false);
```

需要启用户外天气且雾密度大于零。完整运行时裁剪视线与有限光锥或光球的交段，在靠近光源处加密采样，检查采样点到光源的遮挡，并按 Henyey–Greenstein 相函数计算一次散射。轻量版 `--fx 2` 使用四个样本并在画面深度处截断，省略采样点到光源的阴影射线。参考[灯塔的旋转光束](../samples/waters/lighthouse.bid)与[海上夜航过场](../samples/timelines/BlueHour.json)。[帆面](../samples/waters/canvas.bid)的接缝和罗盘图案按三角形重心坐标跟随受风形变。
