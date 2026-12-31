# 《林廊》分区漫游模板

《林廊》是一段 33 米的展廊。玩家沿中线穿过入口、蕨庭、天球、肖像与暮门。铜环、琥珀球、石雕和蕨叶用于观察近景反射、透射与遮挡。远处的立柱使用简化关卡，便于比较区域切换前后的轮廓。

```sh
tenon init Gallery --template cloister
tenon assets Gallery --strict -o 地图.html
tenon run Gallery
```

用 W、S 前后移动，A、D 转动视角。空格切换自动前行，P 暂停，R 回入口。触屏可同时按住方向按钮并环顾，菱形按钮控制自动行走。手柄使用游戏的环绕控制配置。漫游路线固定，离开走廊的自由行走需要游戏自行添加碰撞和导航。

## 编辑展廊

- `assets/Base.tnm` 放置相机、环境、灯光和地面。`assets/Bay.tnm` 与 `assets/Distant.tnm` 使用相同原点，分别定义近处与远处的一跨。
- `assets/Layout.json` 决定区域、重复实例、展品摆放和加载范围。编辑后用下列命令重建 `Walk.tnw`，再对照 HTML 中的区域图检查边界和资源预算。`tenon.stream` 告诉轻量客户端将这些资源打成 64 KiB 的可复用块。
- `game.bid` 的游戏对象持有位置和视角。切换区域只替换场景。若目标区域仍在加载，角色会在边界等待，可以转身退回原场景。首个场景就绪前，画面展示旋转的铜环。

```sh
tenon assets Gallery --world Gallery/assets/Layout.json -o Gallery/assets/Walk.tnw
tenon assets Gallery --strict -o 修改后.html
tenon package Gallery --target all -o Gallery-Build
tenon package Gallery --target web -o Gallery.html
```

通过 HTTP 提供 `Gallery-Build/web` 时一并保留 pages 目录。单文件版直接读取内嵌数据。两种导出都能使用 WebGPU 计算光追。离线包仍受浏览器的 WebGPU 可用性和设备限制。

## 检查每次切换

```sh
Gallery-Build/linux/bin/game --demo --headless --no-audio --backend cpu \
    --quality live --width 640 --height 360 --fps 6 --frames 84 \
    --watch walk --trace 漫游.json -o 暮门.png
tenon frames 漫游.json -o 帧分析.html
```

轻量客户端可用 `--demo --ticks 840 --stride 10 --debug --trace 轻量版.json`。网页可用 `?demo=1&debug=1&ticks=840&stride=10&watch=walk`，完成后下载帧记录。固定时钟下首载同样占用逻辑步数。连续模拟超过 8 步没有绘制时，也会执行一次区域更新，离线稀疏回放不会因为减少绘制而跳过预取。若增加了资产或改变读取预算，可以延长回放。

终点统计的 `visits` 包含首次进入，走完整段为 5。`warm` 是进入时场景已准备好的次数，最多 4 次。`held` 记录等待加载而暂停位置更新的逻辑步数。`walk` 检查点同时给出玩家坐标、角度、区域名、候选准备状态和已装入的子关卡数。更多说明见[世界分区](regions.md)、[脚本调试](script-debug.md)和[性能测量](performance.md)。

素材作者和 CC0 来源见项目的 `assets/CREDITS.txt`。
