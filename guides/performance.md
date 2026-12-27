# 性能测量与画质开关

这些是当前开发机上的本地对照，系统报告 4 个 CPU 核心。数值用于比较同一环境里的改动，不能推断玩家机器、独显或 RTX 上的帧率。

## 完整 Linux 运行时

相同游戏和场景代码，Release 构建，Bid `-O2`。分别将 `TENON_NATIVE_PREVIEW` 设为 `OFF` 和 `ON`，保持 `--backend cpu`，使用 Embree。加速构建还启用了 TBB。每场景每种配置交替跑 5 次，每次 12 帧，取 `--profile` 中平均帧耗时的中位数。末帧写盘时间不计入。画面为 384 × 216。

| 场景 | Bid 参考版，毫秒 | 加速版，毫秒 | 耗时比 |
| --- | ---: | ---: | ---: |
| 海洋 ocean | 113.82 | 29.31 | 3.88 |
| 河流 river | 119.98 | 28.47 | 4.21 |
| 瀑布 falls | 131.08 | 37.58 | 3.49 |
| 爆浆 burst | 86.88 | 41.10 | 2.11 |
| 浊蚀 ichor | 90.83 | 41.00 | 2.22 |

五个场景的末帧逐通道比较，最大误差为 1 个 8 位色阶。单组命令如下。

```sh
./build/bin/tenon render --scene ocean --backend cpu --quality live --profile \
  --width 384 --height 216 --fps 24 --frames 12 -o build/ocean-check.png
```

### 夜景、雾与辉光

用 `--scene wind --clip Salute --lod 2 --backend cpu --quality live --width 384 --height 216 --fps 30 --frames 24 --profile` 做了三轮交替测试。两次构建共用同一发布版渲染库，仅切换月亮、星空、雾和辉光的执行路径。Bid 参考版与并行版的 `atmosphere` 耗时中位数分别为 26.60 和 1.55 毫秒，全帧分别为 49.09 和 24.18 毫秒。末帧 PNG 的 SHA-256 相同。此项不包含窗口交换、编码或播放音频。

## 桌面轻量播放器

测试《逐潮》的演示输入，关闭音频、无窗口、每个模拟步绘制一帧，每种配置交替 5 次，取进程耗时中位数除以帧数，包含启动成本。结果以毫秒计。1、2、4 和 8 线程在同一场景的参考截帧逐字节一致。

| 软件画质 | 画面 | 帧数 | 单线程 | 四线程 |
| --- | --- | ---: | ---: | ---: |
| `--fx 1` | 800 × 450 | 20 | 46.58 | 24.51 |
| `--fx 1` | 384 × 216 | 30 | 32.09 | 21.89 |
| `--fx 2` | 800 × 450 | 20 | 132.80 | 46.95 |
| `--fx 2` | 384 × 216 | 30 | 49.90 | 25.73 |

```sh
time env TENON_SOFTWARE_THREADS=4 ./Voyage/linux/bin/game-live \
  --no-audio --headless --demo --ticks 20 --stride 1 --width 800 --height 450 --fx 2
```

## 浏览器

WebGL 2 的基本材质着色器跳过场景中没有使用的贴图和镂空分支，按需要增加变体并限制程序数量。Chrome 的 SwiftShader 软件 WebGL 测试里，《逐潮》标题页从冷启动到完成 12 帧，三次交替测试的中位数从 14.89 秒降至 3.37 秒。两种版本末帧相同。测试参数为 `?renderer=gpu&width=320&ticks=12&stride=1&fx=2`。这项测量包含编译、加载和浏览器调度，不能等同于持续帧率。

建议先用 `--renderer auto` 或默认的网页配置。GPU 时间不足时先降低 `fx` 或内部分辨率，高密度模型可再调大 `detail-px`。软件模式只在最高档执行逐像素水面光学计算。完整 Linux 渲染器需要分别检查 `pose`、`submit`、`trace`、`GI`、`water` 等耗时，避免把模拟或混音耗时算成渲染提速。
