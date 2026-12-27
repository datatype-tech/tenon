# 帧调试、实体拾取和性能记录

## 窗口

用 F3 开关统计，F6 冻结或继续，F7 前进一步并保持冻结。游戏的暂停菜单和录制文件不会收到这些操作。冻结后仍可关闭窗口。重新开始时，暂停期间的时间不会进入物理模拟。

| 播放器 | 在哪里看 | 单步的意义 |
| --- | --- | --- |
| Linux 完整版 | 左上角显示后端、内部尺寸、各阶段计时、节点和三角形数量、鼠标下的物体编号和深度。暂停时标题栏显示已画帧数 | 互动游戏推进一次 60 Hz 更新。定帧演示、回放或场景推进一帧 |
| Windows 和 Linux 轻量版 | 标题栏显示后端、尺寸、FPS 和已画帧数 | 一次 60 Hz 更新 |
| 网页 | 顶栏调试按钮打开帧时间曲线、Wasm 内存和帧号。手机可点冻结和单步，关闭面板继续运行 | 一次 60 Hz 更新 |

在网页、Windows 和 Linux 轻量游戏里，F6 冻结后可以按 F8 [拍摄当前帧](photography.md)。拍完后仍停在同一逻辑步，F7 可继续单步。

网页可通过 `?debug=1` 自动打开面板。按面板内的下载按钮，保存最近 240 帧以内的计时和内存记录。CPU 耗时包括提交绘制命令的开销，浏览器中的异步 GPU 工作可能稍后才完成。

## 双击查看一份离线报告

![离线帧检查器选中雕像，可查看表面材质和帧耗时](media/inspector.png)

自建项目可运行 `tenon studio 工程目录`，在[工作台](studio.md)的「帧调试」中选择输入和帧数，点「捕获帧报告」后直接检查游戏的最后一帧。以下命令适用于独立场景。

```sh
./build/bin/tenon render --scene meridian --quality live --width 832 --height 468 \
  --frames 6 --pick 361,188 --inspect build/courtyard.html -o build/courtyard.png
```

用支持 `DecompressionStream` 的浏览器打开 `courtyard.html`。HTML 内含最后一帧的场景图、像素数据、场景树和每帧计时，无需启动 HTTP 服务。完整 Linux 游戏的 `bin/game` 同样支持这个选项。报告不包含游戏 HUD。对外分享前请检查实体的自定义属性。

- 单击画面查看对应物体的轮廓、世界位置、材质、深度和实际表面采样值。场景树中选择的实体可能被遮挡或在视野外。
- 数字键 **1–7** 依次切换最终画面、深度、法线、反照率、粗糙度、运动和对象 ID。按 **/** 搜索名称、类型或编号，**Esc** 清除选择。
- 在耗时图上点选、拖动、用左右键移动，或直接定位最慢帧。这里切换的是计时数据。需要查看较早的场景时，用同一份回放和 `--frames N` 重新截取。
- **导出 JSON** 保存原始场景快照及命令行指定的拾取点。需要精确对照其他通道时用 `--aov-dir` 生成浮点 PFM。

主图保留输出分辨率。辅助网格最多保留 2,359,296 个样本，超过时均匀降低采样密度，底栏标明两种尺寸。网格中保留整数对象 ID 和浮点深度。法线、反照率和粗糙度量化为 8 位，运动为有符号 1/16 像素。命令行 `--pick` 始终读取原始内部像素。

## 复现并定位一帧

```sh
T=./build/bin/tenon
$T render --scene studio --backend cpu --width 640 --height 360 \
    --pick 310,185 --inspect build/ball.json -o build/ball.png
$T play --game voyage --headless --demo --backend cpu --quality live \
    --frames 60 --record build/route.tnr --trace build/route.json -o build/route.png
$T play --game voyage --headless --replay build/route.tnr --quality live \
    --debug --inspect build/sea.json --pick 175,128 -o build/overlay.png
```

Linux 完整版的 `--inspect` 和 `--pick` 读取无窗口渲染的最后一帧。坐标从输出画面左上角的 (0,0) 起算，未指定时读中心。经过重建或超采样时，记录的是映射到内部渲染分辨率的像素中心。拾取使用渲染辅助通道，忽略字幕、HUD 和景深虚化。

- `pick` 含物体编号、实体句柄、名称、材质索引、视空间深度、世界法线、线性反照率、粗糙度和运动向量。物体编号为零时通常是背景。句柄 -1 表示无法关联当前场景树中的实体。
- `materialTable` 给出材质的基色、金属度、粗糙度、透射率、折射率和自发光常量。纹理和法线贴图的效果可从像素拾取结果核对。
- `entities` 保存树中每个实体的父节点、种类、可见状态、属性及行优先 3×4 局部和世界矩阵。编号用于对照同帧的 ID 通道，跨帧引用实体应使用带代数的句柄。
- `--trace` 逐帧写出 Chrome Trace Event JSON，可在 Perfetto 导入。按阶段记录 CPU 侧经过时间，含同步和传输。帧索引从零开始，只统计实际绘制的帧。无窗口游戏为此会画出所有帧。
- `--profile` 只打印平均阶段耗时。`--debug` 会把面板绘入最终 PNG 和视频。线性 PFM 和辅助通道不含面板。轻量版加 `--debug` 可在退出时打印尺寸和帧数。

诊断文件需要新路径。引擎会创建父目录，成功结束后才发布各个文件。长时间跟踪会持续占用磁盘，建议使用 `--frames` 或回放限定记录长度。
