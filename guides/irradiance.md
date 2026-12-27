# 离线烘焙间接光

有些光源只会出现在相机背后。例如一块红色发光板照亮了白墙。即使游戏画面中看不到红板，墙面也应保留红色反射。Tenon 可以在 Linux 开发机上用 Embree 追踪场景，再把照明结果随关卡一起交付。播放时不需要计算同样的光线路径。

## 重新烘焙《子午庭》

在引擎源码根目录执行以下命令，安装版将第一行换成 `T=./bin/tenon`。

```sh
T=./build/bin/tenon
$T init Garden --template meridian
$T bake Garden/assets/Atrium.tnm --min -3.8,-0.65,-3.1 --max 4.2,4.35,3.9 \
  --grid 33,21,29 --rays 512 -o Garden/assets/Relit.tgi
```

输出包含 20,097 个探针，每个探针追踪 512 条初始光线，文件长 643,152 字节。烘焙会跳过关卡原来的光照缓存，即使原缓存遗失也能重新生成。命令只写新文件，重复使用已有目标会报错。将 `Atrium.tnm` 中 `Dawn` 实体的 `irradiance` 改成 `"Relit.tgi"` 再运行，或直接用模板中已附带的 `Courtyard.tgi`。删除项目中不再使用的旧副本后重新打包，避免发布包包含多套缓存。

```sh
$T render --scene Garden/assets/Atrium.tnm --quality live --tone filmic -o build/look.png
$T package Garden --target all -o build/Garden-release
```

## 添加到自己的关卡

1. 选取人物可以到达的世界坐标范围。给六面各留至少一层网格的外沿。`--min` 与 `--max` 是网格两端探针的坐标，坐标绝对值不超过 1,000,000，同轴相邻探针间距至少为 0.001。相机位置、焦距、图像尺寸均不决定烘焙范围。
2. 给会移动的物体和灯光写入 `bake=false;`，其子树在烘焙期间一同隐藏。场景的相机和天空仍提供全局设置。只在 Bid 游戏逻辑中创建的实体不会出现在静态 TML 烘焙中。
3. 用 `tenon bake` 生成项目 `assets/` 下的 `.tgi` 文件。`--grid` 默认 16,8,16，单轴 2 到 96 个探针，三轴乘积不超过 262,144。`--rays` 默认 128，允许 16 到 1024。狭窄空间优先减小探针间距，光源很小时适当增加光线数量。
4. 给已声明的 `type=sky` 加上 `irradiance`，按关卡文件所在目录解析。`indirect` 的范围是 0 到 1，默认 1。可在[关卡编辑器](editor.md)里比较不同权重，0 会禁用这份漫反射覆盖。一个场景只能加载一个体积。Bid 游戏也可调用 `scene.irradiance(path,weight)`，返回值表示加载是否成功。

```text
entity Dawn {
    type=sky;
    environment="forest_slope.hdr";
    yaw=205;
    exposure=-0.92;
    irradiance="Courtyard.tgi";
    indirect=0.84;
}
```

## 光照、精度与限制

- 烘焙器在每个网格点采样球面，计算直接光、材质自发光、HDR 环境与一次额外的漫反射传输。每个点以六个有向 RGBE 颜色保存余弦加权结果，另存面向坐标轴的遮挡距离。文件含 48 字节头部，每个探针 32 字节，使用小端序。
- 运行时按表面法线选择方向，混合附近的八个探针。用距离与朝向降低背面穿墙漏光，在边界一层内淡出到实时环境光。薄墙、狭小孔洞、镜面与玻璃焦散无法用这类稀疏漫反射体积准确表现。
- Linux 完整版在零反弹预览中使用它。开启多次反弹、`--gi probes` 或 `--gi radiance` 时不叠加这份光照。网页、Windows 和 Linux 轻量播放器在 `fx=2` 生效。直射光、动态阴影、镜面与画面后处理仍实时计算。
- 缓存反映制作时的场景。移动大型遮挡物、切换天空或修改灯光后，需要重新烘焙才能更新静态间接光。优先使用实时 GI 或完整路径追踪来拍摄持续变化的布光。
- 文件与颜色贴图、HDR 天空共用图集。WebGPU 受设备存储缓冲区大小和内存限制，制作大场景时须预留图集容量。格式检查包括版本、长度、尺寸、取值与探针有效范围。

回归用例见 [CPU 和 Vulkan](../tests/cli/bake.py) 及[轻量播放器](../tests/portable/panorama.py)。其中包含镜头外的红色发光板、遮挡、烘焙排除、损坏文件与路径追踪能量对照。
