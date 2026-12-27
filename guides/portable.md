# 用同一个 Bid 工程发布桌面和网页游戏

编译主机为 Linux x86-64。网页交付一个可放入静态 HTTP 服务的目录，Windows 交付 x86-64 的 `game.exe`，Linux 可以选择完整运行时或轻量播放器。玩家无需安装 Bid、Python 或开发包。单文件网页可直接双击打开。

游戏运行时按 F8 可拍摄[光追照片](photography.md)。在网页画面选项里也可打开摄影面板，支持点击对焦、调整光圈和曝光、下载 PNG。

运行 `tenon studio 工程目录` 可打开[发布工作台](studio.md)，自动压缩、计算校验值并保留发布记录。

项目可通过[自定义 HTML 模板、样式和字体](web-template.md)给网页播放器换肤，也可以直接沿用内置页面。

## 准备构建主机

本次验证使用 [Bid 0.5.0 的 e3975ce 版本](https://github.com/datatype-tech/bid/blob/e3975ce475c93dc01b88645ce2457bebaa565bdb/docs/targets.md) 和 LLVM 18。仅看版本号无法确认编译器是否带有 WebAssembly 后端。以下探测会建立临时工程，编译并链接每种目标格式，结束时清理探测文件。它不验证显卡驱动。

```sh
sudo sh tools/install-ubuntu.sh --portable
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DTENON_PORTABLE_TESTS=ON
cmake --build build --parallel 3
./build/bin/tenon --version
./build/bin/tenon doctor --target all
./build/bin/tenon doctor --target web --json
```

主机无需 Vulkan 时，可把 `--cpu-only` 和 `--portable` 一起传入，配置加 `-DTENON_VULKAN=OFF`。轻量播放器仍可使用 OpenGL。安装 SDK 后把命令中的 `./build/bin/tenon` 换成 `./bin/tenon`。源码构建时，CMake 通过 `TENON_BID_RUNTIME` 找到带 `runtime.h` 的 Bid 运行库源码目录，并将所需文件随 SDK 安装。

| 目标 | 构建依赖 | 单独打包后的入口 |
| --- | --- | --- |
| `linux`，默认 | Bid、本机 C 链接器、Tenon 原生库 | `bin/game` |
| `linux-live` | cc、llvm-nm-18、SDK 中的 SDL3 静态库、系统 libGL.so.1 | `game` |
| `windows` | x86_64-w64-mingw32-gcc、llvm-nm-18 | `game.exe` |
| `web` | clang-18、wasm-ld-18、llvm-nm-18、WASI libc、wasm32 builtins、Binaryen wasm-opt | `index.html` 和同目录文件 |
| `all` | 上述依赖的并集 | `linux/bin/game`、`linux/bin/game-live`、`windows/game.exe`、`web/index.html` |

打包完整 Linux 游戏时，若 Bid 编译器旁或标准安装的 `lib/` 下存在配套的 `libbidrt.a`，引擎只生成一次目标文件。开发副本 `build/game` 使用当前 SDK，发行版 `bin/game` 直接链接为 `$ORIGIN/../lib`。固定工具链、源码和依赖后，SDK 所在目录的长短不会再改变发行版的链接结果。只有单文件编译器时仍能使用其内置运行库，此时发行版的构建编号和 ELF 布局可能因编译目录而异。

工具搜索路径可以用 `BID`、`CC`、`TENON_WIN_CC`、`TENON_WASM_CC`、`TENON_WASM_LD`、`TENON_WASM_OPT`、`TENON_NM` 和 `TENON_WASI_SYSROOT` 覆盖。交叉编译和打包用 Python 3.9+ 与 CMake 3.28+。Windows 本机启动时使用系统 OpenGL、Win32、XInput 与 waveOut。Linux 主机上的 `run --target windows` 使用 Wine，可配置 `TENON_WINE`。

## 从模板到发布包

```sh
T=./build/bin/tenon
$T init build/Harbor --template voyage
$T check build/Harbor --target all
$T build build/Harbor --release --target windows
$T run build/Harbor --target linux-live -- --intro --renderer auto --fx 2
$T package build/Harbor --target all -o build/Harbor-release
```

`init` 需要空目录。选 `starter` 从一个能跳跃的灯笼开始，`crossing` 是动作游戏《烬渡》，`voyage` 是航海游戏《逐潮》，`showcase` 提供[交互展厅](showcase.md)，`meridian` 提供写实视差解谜游戏[《子午庭》](meridian.md)。游戏规则、关卡交互、镜头、声音事件和 HUD 都直接修改工程的 `.bid` 文件。可以编辑 `assets/Intro.json` 调整航海开场，见[过场动画](cinematics.md)。

- `check` 对 Linux 使用 `bid check`。其他目标还完成实际编译、资源打包和链接检查，能发现缺失的原生接口。
- `build` 默认使用开发优化等级，`--release` 使用 `-O2`。生成物分别放在项目的 `build/game`、`build/linux-live`、`build/windows` 和 `build/web`。
- `run` 接受单个目标。双短横线后传入启动选项。相对路径以运行命令的工作目录为准。
- `package` 自动构建发布版，把可运行文件、必需资源和声明写入新目录。指定的目录已存在时返回错误，保留原有文件。
- 外部数据放在 `assets/`，使用 `import("tenon.engine.assets.library").project()` 取根目录。所有文件都会进入包。避免将密钥、缓存和源文件放进去。资源目录不接受符号链接。轻量播放器将资源编入只读数据段，存档和回放独立写入。

### 只打包实际使用的共享资源

项目的 `assets/` 始终全部打包。可将版权说明写入 `assets/CREDITS.txt`，轻量版发布时会在 `licenses/Project.txt` 留一份可读副本，单文件网页也会带上这份说明。

工程根目录还可以放一个 UTF-8 文本文件 `tenon.assets`，每行填写一个相对 SDK 的 `samples/` 路径。下面这份清单只保留中英文字体和一种铃声。

```text
# Used by the HUD and sound mixer
game/fonts/DejaVuSans-Bold.ttf
game/fonts/DroidSansFallbackFull.ttf
game/audio/bell.wav
```

没有清单时，轻量版按链接符号收集相关资源，完整版保留公共示例资源。提供清单后，所有平台以清单为准，空文件会移除全部共享资源。使用清单的构建主机需有 Python 3.9+。打包器自动附上所选字体的许可。完整运行时的 F3 调试面板依赖 `game/fonts/DejaVuSans-Bold.ttf`。

清单支持 `ttf`、`wav`、`ogg`、`glb`、`tnm` 和 `json`，检查时会拒绝重名、越界路径、通配符、链接和缺失文件。动态组合的文件名和模型 LOD 也要逐一列入。发布前请在移走工程目录后运行一次成品，覆盖会加载新关卡、音效或存档的流程。

编译时，工具把 Bid 依赖和目标平台的启动、文件与资源接口放入临时目录。原工程的 `main.bid` 与游戏代码保持原样。Bid 的 `obj --target` 生成目标文件，C 适配层提供平台调用。浏览器宿主用 Asyncify 暂停在事件泵上，每帧通过 `requestAnimationFrame` 恢复。隐藏标签页暂停计时。WebGL 与桌面 GL 共用 GLSL。

多次构建会复用项目 `build/.tenon-objects/` 中的对象。目标、编译选项、编译器和导入源码参与校验，未修改游戏代码时仍重新打包资源。Web 的最终优化还校验链接后的整个模块。需要对照测试时，用 `TENON_NO_CACHE=1` 跳过轻量版的缓存读取。

## 独立网页文件

```sh
./build/bin/tenon package build/Harbor --target web -o build/Harbor.html
```

当 `--target web` 的目标路径以小写 `.html` 结尾时，打包器把模块、样式、图标、游戏、资源与第三方声明嵌入同一份 HTML。复制这个文件即可离线试玩。浏览器对本地文件的持久化存储支持各异，保留重要回放时请导出 `.tnr`。大项目建议发布目录版，浏览器可以边下载边编译 Wasm，避免单文件的 Base64 体积与内存开销。

## 本地网页预览

```sh
./build/bin/tenon run build/Harbor --target web -- --port 8000
# 如果只有发布包，可在本机单独启动静态服务
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/Harbor-release/web
```

以上任选一条。打开 [本地预览](http://127.0.0.1:8000/)，或用 [WebGL 演示](http://127.0.0.1:8000/?intro=1&demo=1&renderer=gpu&fx=2)。目录版直接双击 index.html 的 `file://` 方式不能可靠加载 Wasm。内置预览只监听回环地址，白名单只包括游戏文件。发布时保留全部相对路径，用 `application/wasm` 提供游戏模块。首次点击或按键解锁浏览器声音。

| 选项 | 用途 |
| --- | --- |
| `?lang=zh&intro=1` | 中文和开场动画，也支持 `lang=en` |
| `?renderer=auto&fx=1&width=800&height=450` | 自动选择 WebGL 2 或软件绘制，默认宽高比 16 比 9 |
| `?weather=storm&wind=12.5&lod=2` | 天气、风速和模型档位 |
| `?demo=1&record=1&save=1&ticks=1440&stride=30` | 跑完 24 秒模拟，保存回放和最佳成绩 |
| `?replay=1` | 播放当前浏览器上次保存或导入的记录 |
| `?resume=1&resume-tick=420` | 重建前七秒的游戏状态，接着由玩家操作 |
| `?demo=1&audio=1&layout=stereo&ticks=360&stride=30` | 《逐潮》或《烬渡》离线混音六秒，在回放菜单下载 WAV |

`ticks` 指 60 Hz 的模拟步数，设置后按 `stride` 合并绘图以快速运行。日常游玩时省略两者。手动游戏默认按站点路径和游戏标题把偏好与最佳成绩保存在 localStorage。演示和回放默认不保存成绩。回放菜单支持保存本局、导出和导入 `.tnr`。浏览器离线 WAV 只在本页内存生成，上限 96 MiB，不会上传。

## 桌面播放器

```sh
./build/Harbor-release/linux/bin/game-live --help
./build/Harbor-release/linux/bin/game-live --intro --renderer gpu --fx 2 --save-dir harbor-saves
./build/Harbor-release/linux/bin/game-live --headless --demo --intro --ticks 1440 \
  --stride 60 --record run.tnr --capture end.png --layout stereo --audio-out mix.wav
./build/Harbor-release/linux/bin/game --headless --backend cpu --quality live \
  --replay run.tnr --fps 60 --width 480 --height 270 -o full.png
```

Windows 的 `game.exe` 与 `game-live` 使用相同选项。F11 切换全屏。轻量版 `--headless` 使用软件绘制，`--capture` 输出最后一帧 PNG。完整 Linux 版还可导出连续帧、PFM 和辅助通道，参数见[渲染](rendering.md)。

## 从一段输入记录继续游戏

网页端打开回放菜单，先选择“保存本局回放”。下次打开菜单时，拖动“接手时间”并选择“从这里继续游戏”。导入本机的 `.tnr` 记录后也能这样接手。在未再次保存前，浏览器保留原记录。

```sh
G=./build/Harbor-release/linux/bin/game-live
$G --headless --intro --demo --ticks 420 --record harbor.tnr
$G --resume harbor.tnr --record another-route.tnr
$G --resume harbor.tnr --resume-tick 300 --record earlier.tnr
```

桌面版用 `--resume FILE.tnr` 从记录末尾接手，或用 `--resume-tick N` 指定已经过去的 60 Hz 模拟步数。N 从 1 到原记录总步数。新 `--record` 文件包含接手前的原始输入，可以独立回放。`--ticks`、完整 Linux 版的 `--frames` 以及导出的 WAV 都只计接手后的部分。重建会推进混音器内部状态，抑制旧音频的设备输出、写盘和旧进度的存档覆盖。读取失败时不会启动记录。

恢复耗时随重建步数增长。要求使用相同游戏和兼容的规则、资源、初始条件。当前文件保存输入和设置，不包含渲染历史、运行时外部数据或第三方物理引擎的内存快照。完整 Linux 版和轻量版使用不同的刚体求解器，使用动态刚体决定胜负的项目应在目标平台验证。录制可与 `--resume` 一起用，`--replay` 是只读播放，不能同时指定 `--resume`。

## 渲染、声音和物理的差异

- 完整 Linux 版有 Embree、Vulkan、Jolt、Steam Audio、HarfBuzz 和离线渲染能力。可选 NGX 接口见 [DLSS](upscaling.md)。普通分发包不含 NVIDIA SDK。
- 桌面轻量版使用 OpenGL 3.3，网页使用 WebGL 2。显式指定 `gpu` 且无法创建上下文时会报错。默认 `auto` 可以切换到软件后备。轻量版不提供 Vulkan KHR、DLSS 或完整路径追踪。
- `--fx 0` 为直接着色和方向光阴影。`1` 增加屏幕空间接触暗部、局部反射光和深度感知的水面反射、折射。`2` 同时从太阳方向记录表面反射通量，采样画面外的一次漫反射，再平滑边缘和高亮。阴影图仅覆盖相机目标附近，屏幕空间反射缺失时回落到天空。软件绘制没有这些多遍 GPU 效果。UI 在后处理后合成。
- [glTF 材质](scenes.md)的基础色、金属度与粗糙度、自发光、法线和遮蔽贴图可各用一套独立变换，支持两套 UV 和 `MASK` 镂空。GPU 的方向光阴影和间接光采样也会略过镂空像素。软件绘制按三角形估算纹理覆盖范围，斜视时与 GPU 的细节级别会有差异。
- 三个轻量目标共享独立的刚体求解器。扫掠排序筛选候选，球、胶囊和有向箱体计算接触面、摩擦、反弹、角动量和静置休眠。快速刚体最多自动拆成 32 个子步，极端速度仍可能穿透。不同求解器的浮点轨迹不保证逐位相同。
- 普通项目的 `player.launch` 默认 `--fx 1`。选择 `player.launch_filmic(game,title)` 的写实项目默认 `--fx 2`，网页选项和 `?fx=0/1/2` 或桌面 `--fx` 可以覆盖。最高档使用和完整引擎相同的亮度高光压缩、色域映射与 sRGB 曲线。轻量播放器先从有界的场景画面估计线性亮度，过曝细节受帧缓冲精度限制。软件高画质按像素计算 GGX 反射和方向光阴影，仍使用光栅化。切至 0 或 1 可节省采样与后处理成本。
- `--fx 2` 也会采样关卡天空的 [`.tgi` 间接光](irradiance.md)。在 Linux 制作机上用 `tenon bake` 预计算，打包时让它和 `.tnm` 一起进入 `assets/`。在运行时用 `indirect` 控制静态漫反射的混合权重。
- `--fx 2` 会读取 Bid 透视相机的 `aperture` 和 `focus`，可在过场中从近景平滑拉焦至远景。焦距为 0 时取视点到目标的距离，光圈为 0 时跳过。WebGL 2、OpenGL 和软件光栅都在 UI 绘制前按深度采样，屏幕外的景物无法参与散景。降低到 `--fx 1` 或 `--fx 0` 会关闭这个通道。
- 共用 Bid 混音器，支持 WAV、Ogg Vorbis、混音总线、循环、定位、位置和多普勒。两个游戏模板的 `assets/Intro.json` 均可使用[录音驱动的嘴形与旁白](cinematics.md#用对白带动嘴形)。轻量版每个混音器同时加载的全部片段上限为 300 秒。实时输出为双声道，多声道会下混。耳机空间化用双耳延时和滤波近似。录制可选 `headphones`、`stereo`、`5.1`、`7.1`，采样率 48 kHz。轻量文字使用随包字体，复杂文字整形仍以完整 Linux 版为准。

## 大场景与特效

- 桌面轻量版可用 `--detail-px 2.25`，网页可用 `?detail-px=2.25`。参数范围 0 到 64。正数越大，允许的屏幕误差越大。模型与高度场的预算和计数见[细节加载](detail.md)。
- 烟雾、火星和发光粒子共用 Bid 的发射器、模拟和光源。轻量版裁掉视野外的体积，将至多 512 个可见粒子按中心深度从远到近混合，沿视线积分椭球内的密度。软件模式和 `--fx 1`、`--fx 2` 会在不透明表面截断积分。`--fx 0` 及 GPU 水面只对粒子前沿做深度测试。重叠烟团、体积阴影和能量叠加与完整路径追踪有差异。
- 加 `--ticks 6 --stride 1 --capture checks.png` 可在有窗口的桌面播放器中逐步绘制并保存最后一帧。无窗口加 `--headless`。浏览器对应 `?ticks=6&stride=1`。

### 软件渲染的画质和线程

软件绘制在 `--fx 0` 与 `--fx 1` 使用顶点水面光照。`--fx 2` 先记录不透明表面的颜色与深度，再逐像素计算水波法线、菲涅耳反射、折射路径吸收、焦散、泡沫和雨滴环。视野以外的反射用天空颜色近似。第二遍额外占用每像素 8 字节内存，适合离线截帧和高性能 CPU。网页软件模式可用 `?renderer=software&fx=2`。

Windows 和 Linux 轻量播放器自动将较大画面分成互不重叠的水平区域，最多 8 个线程。设置环境变量 `TENON_SOFTWARE_THREADS=1` 可强制单线程，2 至 8 可指定线程上限。小场景、内存不足或无法创建工作线程时仍有单线程路径。当前 WebAssembly 版使用单线程，不要求 SharedArrayBuffer。

## 网页播放器与帧调试

![Chrome 中的《子午庭》，上方为播放控件，下方是游戏声明的按键](media/web.png)

页面不加载外部字体、统计脚本或云服务。右上角依次提供回放、游戏暂停、静音、画面选项和全屏。画面选项可切换分辨率、特效、渲染器和中英文。应用设置会重新启动游戏，当前局需要保留时请先在回放菜单保存。游戏通过 Bid 的 `pad.hint` 和 `pad.button` 声明自己的快捷键与触屏按钮。

按 F3、打开画面选项中的帧调试器，或在地址后加 `?debug=1`。曲线显示最近 90 帧的间隔，虚线对应 60 FPS。CPU 数字计量浏览器恢复 Wasm 到提交画面之间的主线程耗时。WebGL 可能异步执行，不能把这个数字当作 GPU 耗时。MiB 数值是 Wasm 线性内存容量。

调试器的“冻结”停在模拟步之间。“单步”每次推进一个 1/60 秒模拟步，关闭面板后继续。游戏自己的 P 暂停键仍作为普通输入写入回放。调试器的导出按钮下载最近 240 帧的 `tenon-frames.json`，包含帧号、模拟步、渲染器、内存字节数、呈现时间、帧间隔和主线程耗时（时间均以毫秒为单位）。后台标签页恢复时重置间隔。
