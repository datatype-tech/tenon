# 余晖 · Afterglow

《余晖》是一个可交互的玻璃、金属和镜头样景。关卡使用青色和琥珀色玻璃、黄铜基座、石材表面和 HDR 林间环境。运行时用场景几何追踪光线，没有预先渲染的背景图层。样景本身没有配乐或音效。

```sh
tenon init Studio --template optics
tenon run Studio -- --quality live
tenon run Studio --target web --release -- --port 8000
```

最后两条命令择一运行。用 A、D 环绕，W、S 升降，空格在全景和两个特写间切换，P 暂停，R 复位。也可以用触屏方向键和圆形按钮，或使用手柄映射的移动、瞄准和跳跃操作。F8 拍照功能见[轻量版画质选项](live-rays.md)。命令行加 `--demo` 会自动执行镜头运动。

## 试验材质

1. 在工作台打开 `Studio/assets/Afterglow.tnm`。调节 `Jade` 或 `Honey` 材质的 `ior`，观察后方竖条的弯曲。设为 1 可消除折射偏移。
2. 保持基色接近白色，减小 `attenuation_distance`，观察光程增加时的着色变化。参见[吸收和透射](live-rays.md#折射玻璃)。
3. 调整 `Crystal` 与 `Amber` 的 `segments`，比较近景轮廓与三角形总数。它们的世界位置会被用作两个特写的目标。
4. 在 `game.bid` 设置断点或修改相机轨迹。用 `tenon run Studio -- --demo --break 'optics:shot==1'` 可在第一次切换特写时暂停，查看脚本公开的镜头状态。

## 对比和导出

```sh
tenon render --scene Studio/assets/Afterglow.tnm --quality live --tone filmic --width 960 --height 540 -o Preview.png
tenon render --scene Studio/assets/Afterglow.tnm --quality photo --bounces 6 --spp 72 --width 960 --height 540 --exposure 0.31 -o Still.png
tenon run Studio -- --headless --demo --quality live --fps 30 --frames 360 --video Tour.mp4
tenon package Studio --target all -o Players
```

静帧命令使用关卡中的原始相机。运行游戏和视频导出则由脚本更新相机并重新计算焦距。拍照速度随硬件、采样率和分辨率变化。玻璃表面与内部吸收共用两端参数，轻量版在间接光、阴影、抗锯齿与景深上有独立实现，不能用逐像素相同作为跨平台验收条件。

项目复制了 [Poly Haven 的两种 CC0 资源](../templates/optics/CREDITS.txt)，可直接在项目中替换。
