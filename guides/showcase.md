# 交互展厅

启动现成的展厅或创建自己的 Bid 工程。桌面端的 `--intro` 会直接打开第八场的过场动画。去掉它从日落航线开始。

```sh
T=./build/bin/tenon
$T play --game showcase --intro
$T init build/Exhibits --template showcase
$T run build/Exhibits
$T package build/Exhibits --target all -o build/Exhibits-release
```

## 预览与跳转

| 操作 | 作用 |
| --- | --- |
| A、D 或面板两侧的箭头 | 切换场景。选中进度条时左右键改为每次进退约 1% |
| P、中央播放键 | 播放或暂停 |
| 拖动进度条 | 暂停并跳到新位置。松开后可逐段检查 |
| 右下角倍率按钮 | 在 1、1/2、1/4、2 倍之间切换。对白音高随倍率变化 |
| I、S 或手机上的 +、− | 推近、拉远 |
| F2 或右上放大镜 | 用中英文名称、效果或场景编号搜索。例如输入 `旗帜`、`cloth`、`wind` 或 `06` 都可选中旗阵。上下键或 Tab 选择，回车进入，Esc 返回 |
| 右上昼夜按钮 | 让整条进度对应一天的太阳时。50% 是正午，75% 接近日落。可叠加天气，关闭后恢复场景光照 |
| K 或右上天气按钮 | 切换天气。小圆点代表场景默认值。切换时保留时间和焦距 |
| R、M | 从本场开头重新播放并重置变焦、切换静音 |
| Tab、上/下、Enter 或空格 | 切换焦点和激活按钮，手柄可用十字键与确认键 |

场景依次为海浪与帆船、浅水河道、瀑布、熔浆喷涌、浊蚀、旗帜与头发、雪山关隘、角色表演和材质展厅。一次只打开一个场景。模拟包含时间积分，往回拖动会从稳定的初始状态重算。移动端优先选用较低的细节等级，遇到卡顿可以降低分辨率。

## 修改内容

- `game/catalog.bid` 定义展项、每场的时长和中英文说明。时间长度以 60 Hz 计。第八场的时长由 `assets/Watch.json` 决定。
- `game/exhibit.bid` 处理场景加载和绘制。每次应用变焦前先从原始相机采样。换场时释放旧场景，并重置时域历史。
- `game/search.bid` 组合单行输入框和场景列表，打开时冻结当前时间与对白。回放仅含打开、取消和目标场景编号，回看时搜索框为空。每次换场都会释放上一个场景的独立内存池，详见[内存与性能](performance.md)。
- `game/panel.bid` 负责布局、进度和焦点。按钮通过可回放的单字节操作与游戏逻辑通信。`game/showcase.bid` 中的 `buttons` 同时配置浏览器按键提示和触摸按钮，详见[界面指南](ui.md)。
- 在 `assets/Watch.json` 中调整镜头、灯光、材质、动画、口型和字幕，格式见[过场动画](cinematics.md)。工程只含短音效。需要对白时，可在资源目录加入自己的语音文件。

## 无窗口验证

```sh
T=./build/bin/tenon
$T play --game showcase --headless --demo --backend cpu --quality live \
  --width 640 --height 360 --lod 2 --fps 1 --sequence build/tour \
  --record build/tour.tnr -o build/end.png
$T play --game showcase --headless --replay build/tour.tnr --backend cpu \
  --quality live --fps 2 --width 640 --height 360 --lod 2 -o build/replay.png
```

自动演示每三秒进入下一场。未指定起始过场时，27 秒共 1620 步，结束在第九场。第一条命令每秒写一张图。只要末帧可以省略 `--sequence`。指定 `--no-hud` 可隐藏面板和对白，指定 `--lang en` 切换英文。

[轻量版](portable.md)使用 `--demo --ticks 1620 --stride 90`。网页使用 `?demo=1&ticks=1620&stride=90&record=1&width=480`。在桌面 `--headless` 或浏览器固定步数模式下可直接对照不同平台的 `.tnr` 输入记录。完整渲染器与轻量版的材质、反射和光照精度有所不同。
