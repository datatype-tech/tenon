# 用同一个 Bid 工程发布桌面和网页游戏

编译主机为 Linux x86-64。网页交付一个可放入静态 HTTP 服务的目录，Windows 交付 x86-64 的 `game.exe`，Linux x86-64 可以选择完整运行时或轻量播放器，[Linux ARM64](arm64.md) 使用轻量播放器。玩家无需安装 Bid、Python 或开发包。单文件网页可直接双击打开。

静态几何可以通过 [`tenon.stream` 清单](virtual-mesh.md#随游戏分块交付)按块读取。发布目录时需保留生成的 `pages/`。单文件网页可离线读取全部块。

游戏运行时按 F8 可拍摄[光追照片](photography.md)。在网页画面选项里也可打开摄影面板，支持点击对焦、调整光圈和曝光、下载 PNG。WebGPU 和轻量版 Vulkan 可单独设置照片宽度，最高 3840 × 2160，并选择最多 8 次间接反弹。

可以从同一个发布目录[构建 Windows MSI 和 Linux DEB 安装包](installers.md)。发布时可同时验证 Authenticode 签名及 OpenPGP 清单。

运行 `tenon studio 工程目录` 可打开[发布工作台](studio.md)，自动压缩、计算校验值并保留发布记录。

[联机示例](networking.md)支持 Linux、Windows 和 Web 进入同一房间。在 Ubuntu 24.04 上，使用联机接口的 Linux 轻量游戏需要系统提供 `libcurl4t64`。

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

主机无需 Vulkan 时，可把 `--cpu-only` 和 `--portable` 一起传入，配置加 `-DTENON_VULKAN=OFF`。桌面轻量播放器保留 CPU 光追。构建 Vulkan 计算光追还需要 Vulkan 头文件，启用 Vulkan 时 SDK 自带配套头文件。安装 SDK 后把命令中的 `./build/bin/tenon` 换成 `./bin/tenon`。源码构建时，CMake 通过 `TENON_BID_RUNTIME` 找到带 `runtime.h` 的 Bid 运行库源码目录，并将所需文件随 SDK 安装。

| 目标 | 构建依赖 | 单独打包后的入口 |
| --- | --- | --- |
| `linux`，默认 | Bid、本机 C 链接器、Tenon 原生库 | `bin/game` |
| `linux-live` | cc、llvm-nm-18、SDK 中的 SDL3 静态库 | `game` |
| [`linux-arm64`](arm64.md) | AArch64 工具链、配套 SDL3 静态库、llvm-nm-18 | `game` |
| `windows` | x86_64-w64-mingw32-gcc、llvm-nm-18 | `game.exe` |
| `web` | clang-18、wasm-ld-18、llvm-nm-18、WASI libc、wasm32 builtins、Binaryen wasm-opt | `index.html` 和同目录文件 |
| `all` | Linux x86-64、Windows 和 Web 依赖 | `linux/bin/game`、`linux/bin/game-live`、`windows/game.exe`、`web/index.html` |

打包完整 Linux 游戏时，若 Bid 编译器旁或标准安装的 `lib/` 下存在配套的 `libbidrt.a`，引擎只生成一次目标文件。开发副本 `build/game` 使用当前 SDK，发行版 `bin/game` 直接链接为 `$ORIGIN/../lib`。固定工具链、源码和依赖后，SDK 所在目录的长短不会再改变发行版的链接结果。只有单文件编译器时仍能使用其内置运行库，此时发行版的构建编号和 ELF 布局可能因编译目录而异。

Web 构建会检查最终模块的函数签名，包括从缓存恢复的产物。[V8 的每个函数参数和返回值上限](https://github.com/v8/v8/blob/main/src/wasm/wasm-limits.h)各为 1000。Bid 按值传递嵌套对象时会展开字段。传递大型游戏状态时请使用 `@interface`，启动器已在配置前将实例装入 `engine.gameplay.loop.Game`。

工具搜索路径可以用 `BID`、`CC`、`TENON_WIN_CC`、`TENON_WASM_CC`、`TENON_WASM_LD`、`TENON_WASM_OPT`、`TENON_NM` 和 `TENON_WASI_SYSROOT` 覆盖。meshopt 编解码在 Linux 上用 C++17 编译器，Windows 上优先使用 `x86_64-w64-mingw32-g++`（可设 `TENON_WIN_CXX`），缺少时尝试 Clang 18 的 MinGW 目标，Web 使用 WASI Clang。交叉编译和打包用 Python 3.9+ 与 CMake 3.28+。Windows 启动时使用 Win32、XInput、原始 HID 输入与 waveOut，GPU 模式会加载系统 Vulkan 驱动。Linux 主机上的 `run --target windows` 使用 Wine，可配置 `TENON_WINE`。

## 从模板到发布包

```sh
T=./build/bin/tenon
$T init build/Harbor --template voyage
$T check build/Harbor --target all
$T build build/Harbor --release --target windows
$T run build/Harbor --target linux-live -- --intro --renderer auto --fx 2
$T package build/Harbor --target all -o build/Harbor-release
```

`init` 需要空目录。选 `cloister` 漫游穿过 5 个分区的[《林廊》](cloister.md)，选 `optics` 试用带折射玻璃的[《余晖》摄影样景](optics.md)，`starter` 从一个能跳跃的灯笼开始，`crossing` 是动作游戏《烬渡》，`voyage` 是航海游戏《逐潮》，`showcase` 提供[交互展厅](showcase.md)，`meridian` 提供写实视差解谜游戏[《子午庭》](meridian.md)。游戏规则、关卡交互、镜头、声音事件和 HUD 都直接修改工程的 `.bid` 文件。可以编辑 `assets/Intro.json` 调整航海开场，见[过场动画](cinematics.md)。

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

编译时，工具把 Bid 依赖和目标平台的启动、文件与资源接口放入临时目录。原工程的 `main.bid` 与游戏代码保持原样。Bid 的 `obj --target` 生成目标文件，C 适配层提供平台调用。浏览器宿主用 Asyncify 暂停在事件泵上，每帧通过 `requestAnimationFrame` 恢复。隐藏标签页暂停计时。网页 WebGPU 与桌面 Vulkan 计算管线共用 [WGSL 源码](../portable/compute)。

多次构建会复用项目 `build/.tenon-objects/` 中的对象。目标、编译选项、编译器和导入源码参与校验，未修改游戏代码时仍重新打包资源。Web 的最终优化还校验链接后的整个模块。需要对照测试时，用 `TENON_NO_CACHE=1` 跳过轻量版的缓存读写。多工程或构建机之间可选用[共享缓存与容量管理](build-cache.md)。

本机编辑器的 F5 试玩、带语句断点的调试和单独预览关卡共用相同配置下的 C/C++ 对象。三者分别缓存 Bid 对象和最终 WebAssembly 优化产物。编辑器在链接后使用 Binaryen `-O1`，普通命令行构建和发布包仍使用 `-O2`。打开断点、返回上一种预览或导出时，只有匹配全部输入摘要的产物才复用。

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

以上任选一条。打开 [本地预览](http://127.0.0.1:8000/)，或用 [WebGPU 演示](http://127.0.0.1:8000/?intro=1&demo=1&renderer=gpu&fx=2)。目录版直接双击 index.html 的 `file://` 方式不能可靠加载 Wasm。内置预览只监听回环地址，白名单只包括游戏文件。发布时保留全部相对路径，用 `application/wasm` 提供游戏模块。首次点击或按键解锁浏览器声音。

| 选项 | 用途 |
| --- | --- |
| `?lang=zh&intro=1` | 中文和开场动画，也支持 `lang=en` |
| `?renderer=auto&fx=1&width=800&height=450` | 优先 WebGPU，设备不支持时使用 Wasm CPU 光追，默认宽高比 16 比 9 |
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

在桌面游戏中加 `--frames-zip Walk.zip` 可保存实渲帧和插帧，供网页版或桌面版编辑器[离线比较](live-dlss.md#从游戏导出帧序列)。

Windows 的 `game.exe` 与 `game-live` 使用相同选项。按 F1 打开[画面设置](live-rays.md#桌面画面设置)，F11 切换全屏。轻量版 `--headless` 默认使用 CPU 光追，指定 `--renderer gpu` 时使用 Vulkan 计算光追。运行 Vulkan 版本需要对应的驱动和加载器，Linux 使用 `libvulkan.so.1`，Windows 使用 `vulkan-1.dll`。`--capture` 输出最后一帧 PNG。轻量版按 F3 查看帧时间曲线，`--profile` 和 `--trace` 可记录[帧耗时](debugging.md#桌面轻量版的帧时间)。完整 Linux 版还可导出连续帧、PFM 和辅助通道，参数见[渲染](rendering.md)。

## 从一段输入记录继续游戏

网页端打开回放菜单，先选择“保存本局回放”。下次打开菜单时，拖动“接手时间”并选择“从这里继续游戏”。导入本机的 `.tnr` 记录后也能这样接手。在未再次保存前，浏览器保留原记录。

```sh
G=./build/Harbor-release/linux/bin/game-live
$G --headless --intro --demo --ticks 420 --record harbor.tnr
$G --resume harbor.tnr --record another-route.tnr
$G --resume harbor.tnr --resume-tick 300 --record earlier.tnr
```

桌面版用 `--resume FILE.tnr` 从记录末尾接手，或用 `--resume-tick N` 指定已经过去的 60 Hz 模拟步数。N 从 1 到原记录总步数。新 `--record` 文件包含接手前的原始输入，可以独立回放。`--ticks`、完整 Linux 版的 `--frames` 以及导出的 WAV 都只计接手后的部分。重建会推进混音器内部状态，抑制旧音频的设备输出、写盘和旧进度的存档覆盖。读取失败时不会启动记录。

恢复耗时随重建步数增长。要求使用相同游戏和兼容的规则、资源、初始条件。当前文件保存输入和设置，不包含渲染历史、运行时外部数据或第三方物理引擎的内存快照。完整 Linux 版和轻量版默认选择不同的刚体求解器，使用动态刚体决定胜负的项目可以用 [`open_shared(g)`](audio-animation.md#物理与特效) 固定同一套求解器，并在目标平台回放验证。录制可与 `--resume` 一起用，`--replay` 是只读播放，不能同时指定 `--resume`。

### 四轴回放兼容性

未使用额外镜头轴时继续写原格式。若任一步的量化转向或俯仰非零，录制器自动写 `TENON 5 60`，开场模式追加 `INTRO`。第二行保留版本 4 的偏好设置，没有设置则写 `-`。每段输入写成两个十进制整数，以一个空格分隔。第一个整数保留版本 3/4 的游程、移动轴、按键和 UI 事件。第二个整数是 `cmd.look_code()`，范围 0 到 65024，0 表示镜头居中。镜头轴不同的连续步各自分段。

`Command.encode()` 仍然只编码移动轴和按键。自写录制器请调用 `tape.capture(cmd.encode(), cmd.ui, cmd.look_code())`，读取时依次调用 `cmd.decode(tape.next())` 和 `cmd.decode_look(tape.look())`，再从 `tape.action()` 取得 UI 事件。旧记录读出的镜头轴始终为零。已发布的旧播放器需要更新才能读取版本 5。

## 渲染、声音和物理的差异

- 完整 Linux 版有 Embree、Vulkan、Jolt、Steam Audio、HarfBuzz 和离线渲染能力。可选 NGX 接口见 [DLSS](upscaling.md)。普通分发包不含 NVIDIA SDK。
- [实时光追](live-rays.md)使用 Vulkan 1.1 Compute 或 WebGPU。显式指定 `gpu` 时要求相应计算设备。`auto` 可以切换到 CPU 光追。Windows 和 Linux Live 可用[可选 NGX 模块](live-dlss.md)请求超分、DLAA、光线重建、窗口帧生成及低延迟。
- `--fx 0` 保留主射线和方向光遮挡，`1` 增加局部光源的遮挡检测。`2` 对水面追踪反射与折射，按需添加二次光线、景深和调色。所有模式都先完成场景后处理，再叠加 UI。
- [材质编辑器](surfaces.md)里的方砖、木纹、岩石、层理和苔藓可以和基础色贴图叠加。桌面与 Web 的实时光追、底色调试视图和路径追踪共用这些参数。未投影的基础体木纹按局部坐标计算，物体移动时年轮随物体移动。
- [glTF 材质](scenes.md)的基础色、金属度与粗糙度、自发光、法线和遮蔽贴图可各用一套独立变换，支持两套 UV 和 `MASK` 镂空。主射线与阴影射线都检查镂空。
- 三个轻量目标和完整版可用同一套共享刚体求解器。扫掠排序筛选候选，球、胶囊和有向箱体计算接触面、摩擦、反弹、角动量和静置休眠。快速刚体最多自动拆成 32 个子步，子步内按相对位移连续检测直线运动。高速旋转或连续撞击超出预算仍可能穿透。不同求解器的浮点轨迹不保证逐位相同。
- 普通项目的 `player.launch` 默认 `--fx 1`。选择 `player.launch_filmic(game,title)` 的写实项目默认 `--fx 2`，网页选项和 `?fx=0/1/2` 或桌面 `--fx` 可以覆盖。最高档使用和完整引擎相同的亮度高光压缩、色域映射与 sRGB 曲线。轻量播放器先从有界的场景画面估计线性亮度，过曝细节受帧缓冲精度限制。CPU 和 GPU 按光线交点计算材质。切至 0 或 1 可节省采样与后处理成本。
- `--fx 2` 也会采样关卡天空的 [`.tgi` 间接光](irradiance.md)。在 Linux 制作机上用 `tenon bake` 预计算，打包时让它和 `.tnm` 一起进入 `assets/`。在运行时用 `indirect` 控制静态漫反射的混合权重。
- `--fx 2` 会读取 Bid 透视相机的 `aperture` 和 `focus`，可在过场中从近景平滑拉焦至远景。焦距为 0 时取视点到目标的距离，光圈为 0 时跳过。WebGPU、Vulkan 和 CPU 光追都在 UI 绘制前按深度采样，屏幕外的景物无法参与散景。降低到 `--fx 1` 或 `--fx 0` 会关闭这个通道。
- 共用 Bid 混音器，支持 WAV、Ogg Vorbis、混音总线、循环、定位、位置和多普勒。两个游戏模板的 `assets/Intro.json` 均可使用[录音驱动的嘴形与旁白](cinematics.md#用对白带动嘴形)。长片段支持[分块解码与预读](audio-animation.md#分块解码)。每个轻量混音器共享相当于 300 秒 48 kHz 双声道浮点的 PCM 预算，按短音效的解码大小和长音频的缓存容量计费。实时输出为双声道，多声道会下混。耳机空间化用双耳延时和滤波近似。录制可选 `headphones`、`stereo`、`5.1`、`7.1`，采样率 48 kHz。轻量文字使用随包字体，复杂文字整形仍以完整 Linux 版为准。

## 大场景与特效

- 桌面轻量版可用 `--detail-px 2.25`，网页可用 `?detail-px=2.25`。参数范围 0 到 64。正数越大，允许的屏幕误差越大。模型与高度场的预算和计数见[细节加载](detail.md)。
- 烟雾、火星和发光粒子共用 Bid 的发射器、模拟和光源。轻量版裁掉视野外的体积，将至多 512 个可见粒子按中心深度从远到近混合，沿视线积分椭球内的密度。重叠烟团、体积阴影和能量叠加与完整路径追踪有差异。
- 加 `--ticks 6 --stride 1 --capture checks.png` 可在有窗口的桌面播放器中逐步绘制并保存最后一帧。无窗口加 `--headless`。浏览器对应 `?ticks=6&stride=1`。

### 软件渲染的画质和线程

`--fx 2` 在水面交点计算水波法线、菲涅耳反射、折射、吸收、焦散和泡沫。反射与透射射线可命中相机视锥外的表面。较低档位使用简化水面着色。

Windows 和 Linux 轻量播放器自动将较大画面分成互不重叠的水平区域，最多 8 个线程。设置环境变量 `TENON_SOFTWARE_THREADS=1` 可强制单线程，2 至 8 可指定线程上限。小场景、内存不足或无法创建工作线程时仍有单线程路径。WebAssembly 版支持[可选的多线程光追和并行摄影](web-workers.md)。通过工程的 `tenon.workers` 限制工作线程数量，浏览器没有共享内存时仍可运行。

## 网页播放器与帧调试

![Chrome 中的《子午庭》，上方为播放控件，下方是游戏声明的按键](media/web.png)

[默认页面](web-template.md)不加载外部字体、统计脚本或云服务。右上角依次提供回放、游戏暂停、静音、画面选项和全屏。画面选项可切换跟随窗口或固定分辨率、特效、渲染器和中英文。采样宽度、抗锯齿和画面滤镜立即生效。应用其余设置会重新启动游戏，当前局需要保留时请先在回放菜单保存。游戏通过 Bid 的 `pad.hint` 和 `pad.button` 声明自己的快捷键与触屏按钮。

按 F3、打开画面选项中的帧调试器，或在地址后加 `?debug=1`。曲线显示最近 90 帧的间隔，虚线对应 60 FPS。CPU 数字计量浏览器恢复 Wasm 到提交画面之间的主线程耗时。设备支持时间戳查询时单独显示 GPU 光追和后处理的毫秒数。MiB 数值是 Wasm 线性内存容量。

调试器的“冻结”停在模拟步之间。“单步”每次推进一个 1/60 秒模拟步，关闭面板后继续。游戏自己的 P 暂停键仍作为普通输入写入回放。调试器的导出按钮下载最近 240 帧的 `tenon-frames.json`，包含帧号、模拟步、渲染器、内存字节数、呈现时间、帧间隔和主线程耗时（时间均以毫秒为单位）。后台标签页恢复时重置间隔。
