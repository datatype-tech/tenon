# 环跃 · Arc Relay

[开始试玩](https://code.simalth.me:8080/play/relay/) · [编辑赛道](https://code.simalth.me:8080/editor/?template=relay) · [下载工程](https://code.simalth.me:8080/editor/template-relay.zip)

![黄昏海面上的悬索桥、青色光环和红色滚珠](../editor/ide/previews/relay.png)

## 跑完九环

按空格出发。遇到青环时贴地通过，遇到金环时在橙色横线附近跳起。底部的菱形代表下一道光环所在的车道，短横线标出你选中的车道。初玩可以一直保持默认速度，跟着跳跃提示走。

| 操作 | 键盘 | 屏幕按钮 |
| --- | --- | --- |
| 换道 | A / D | 左右箭头。长按可连续换道 |
| 加速或减速 | W / S | 加号或减号 |
| 开始、跳跃、到终点后重来 | 空格 | 向上箭头 |
| 暂停、重置 | P、R | 使用播放器菜单 |

只在九环全中时更新最佳用时。漏掉一道仍然可以跑到终点。成绩文件为当前玩家目录的 `relay.json`，记录的是 60 Hz 的模拟步数。安装版[游戏库](setup.md#游戏库)会把它换算成秒。

## 改动一条路线

```sh
./bin/tenon init Bridge --template relay
./bin/tenon editor Bridge
```

打开 `assets/Track.tnm`。选中 `Gate2`，把位置 X 从 −1.8 改成 1.8。保存并按 F5。第二环应当从左道移到右道。修改父节点就能一起移动环框、发光边和标记。金环下方的起跳线也跟随对应的父节点。可以在编辑器里直接改关卡。修改玩法脚本后，在本地 SDK 中重新编译。

- 道路沿负 Z 轴延伸，三条车道的 X 是 −1.8、0、1.8。建议让低环的 Y 为 0.86，高环为 1.86。改高度时一起调整发光材质和起跳线。
- 保留 `Orb` 和 `Gate1` 至 `Gate9` 的名称。相邻两环至少隔 3 米。连续跳跃需要足够的落地时间，默认相隔 12 米。
- 三段路共用主场景。打开 `assets/Relay.tnw` 查看各段装入的桥面接缝和塔架。桥段的模型见 `Bay.tnm` 与 `Pylon.tnm`。项目只使用引擎内置几何体。

## 验证跨区运动

```sh
./bin/tenon run Bridge -- --demo --headless --backend cpu --lang zh \
  --width 640 --height 360 --fps 1 --frames 14 --no-audio \
  --record pass.tnr --watch relay --trace relay.json -o finish.png
```

在未改过的模板中，演示命中 9 环，用时 673 步，约 11.22 秒。输出中的 `transfers 2` 和 `in air 2` 表示发生两次换区，两次都在空中。[回放测试](../tests/cli/project_relay.py)同时检查图片、音频和存档。把上面的 `--demo` 和 `--record pass.tnr` 换成 `--replay pass.tnr` 就能复跑。改动第二环后重放原始输入，会少中一环。

[赛道脚本](../templates/relay/course.bid)在每次激活后新建共享物理世界，调用 [`bind_body`](region-motion.md) 恢复位置、朝向、线速度和角速度。滚珠的轨迹穿过光环平面时，使用相邻模拟步之间的交点判断是否命中。游戏过程由固定步长驱动，绘制时才同步模型与跟随镜头。输入处理和演示驾驶见 [race.bid](../templates/relay/race.bid)。
