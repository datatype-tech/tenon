# 对影

[试玩](https://code.simalth.me:8080/play/counterform/) · [在网页编辑器打开](https://code.simalth.me:8080/editor/?template=counterform) · [模型来源](../templates/counterform/CREDITS.txt)

每座雕像有 12 个位置。把两个菱形分别移到各自的两条短线之间，然后按空格确认。对齐会让菱形变色，转完一圈回到原位。三关依次使用独立转盘、反向联动、双盘联动。手指可以直接按方向键和确认键。

完成全部姿态后会显示总步数。每个转盘每转一格算一步，同时转两个转盘算两步。启用存档时还会显示历次最少步数。

| 操作 | 键盘 | 触屏 |
| --- | --- | --- |
| 左盘后退或前进 | A / D | ‹ / › |
| 右盘后退或前进 | S / W | − / ＋ |
| 确认姿态、通关后重玩 | 空格 | ◎ |
| 暂停、从第一关重新开始 | P、R | 播放器工具栏 |

按一下转动一格，按住 22 个模拟步后，每 10 步重复一次。用电脑时可把网页地址末尾加上 `?lang=en` 切换为英文。

## 制作自己的工程

```sh
tenon init Sculpture --template counterform
tenon editor Sculpture
```

1. 打开 `assets/Counterform.tnm`。选中 `Porcelain` 或 `Patina` 改材质，再按 F5 检查。脚本按名称查找 `Copper` 和 `Ivory`，旋转时保留各自的父节点和初始姿态。
2. 在资源浏览器打开 `assets/Marble.tvg`。两座雕像共用这一个文件，模板初始化时从原始 glTF 烘焙出 525 页。尝试将 `Ivory` 的 `gpu_kib` 从 4272 改到 876，观察远近细节及预算变化。详见[虚拟网格](virtual-mesh.md)。
3. 打开 `assets/marble_bust_01/marble_bust_01.gltf` 可以重新生成新文件。选择第一个部件，使用新的输出名。替换雕像的 `src` 后保存关卡。
4. 本机 SDK 可修改 `dials.bid` 改变目标及操作规则，`panel.bid` 控制标记和文案。网页和便携编辑器可改关卡和资产，运行内置玩法。修改脚本后导出 ZIP，用本机 SDK 重新编译。

## 复现通关

```sh
tenon run Sculpture -- --headless --backend cpu --demo --fps 1 --frames 12 \
  --width 384 --height 216 --record solved.tnr --watch dials --trace dials.json -o solved.png
tenon run Sculpture -- --headless --backend cpu --replay solved.tnr \
  --width 384 --height 216 -o replay.png
```

模拟频率为 60 Hz。录制时引擎只画 12 帧，仍然计算完整的 720 个模拟步。默认演示用 12 次转动完成 3 组姿态。`dials` 观察点记录两个位置、操作数和进度。可在[脚本调试器](script-debug.md)按条件停在第二关或第三关。

### 转盘算法

若两个转盘在一个模拟步的输入为 x 和 y，按下 D、W 算正方向。下表的变化量均对 12 取模。

| 关卡 | 铜像 | 白像 |
| --- | --- | --- |
| 1 | x | y |
| 2 | x | y − x |
| 3 | x + y | x + 2y |

每组规则都能到达全部 144 种位置组合。演示先求转动量，再发送和玩家相同的指令。修改规则后，可调整 `pilot` 并重跑回放测试。
