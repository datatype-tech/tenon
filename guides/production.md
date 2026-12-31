# 用 Tenon 制作可发布游戏，还要核对什么

当前最完整的路径是单机游戏。用 Bid 实现规则，TML 摆放场景，Linux 主机构建客户端和视频。`--target all` 会产出三个平台的可运行目录。发布前还要在目标机器验收帧率、驱动、手柄、声音设备和存档升级。

[UE5 工作流对照表](engine-comparison.md)按子系统列出示例、检查入口和生产差距。

## 制作能力与边界

| 环节 | 已有能力和验证入口 | 尚需补齐的生产能力 |
| --- | --- | --- |
| 工程、关卡 | [项目编辑器](ide.md)提供 Bid 高亮与诊断、工程树、[框选、成组和批量编辑](ide.md#多选和成组)、[材质编辑器](surfaces.md)、[动画图与姿势调试](ide-cinema.md#动画状态机)、资源浏览、分栏编辑、历史恢复和内嵌试玩。[TML 编辑器](editor.md)支持拾取、移动、材质、相机、撤销、保存冲突检测、光追预览和[组合预制体、逐层合并、跨关卡同步与资源引用](prefabs.md)、[跨关卡移动和重命名文件与目录](prefabs.md#移动资源)、[跨工程导入资源包](prefabs.md#跨工程资源包)、[按依赖迁移源文件并复核自动生成结果](prefabs.md#一起迁移导入规则) | [导入前缀](prefabs.md#为同名资产添加前缀)可隔离同名资产。[同机协作与三方合并](team.md)支持共享草稿和逐项解冲突。跨机在线编辑、多人权限和版本库托管需另行安排。静态扫描无法穷举运行时组合的路径 |
| 资产 | [源资产与增量导入](imports.md)、[glTF、GLB、材质和动画](scenes.md)、[meshopt 压缩与跨端解码](import-models.md#压缩-gltf-数据)，[细节层级和按页加载地形](detail.md)，[静态模型分层、分块传输与页缓存](virtual-mesh.md)，[GPU 顶点池、驱动堆预算与自动调度](virtual-mesh.md#根据设备余量改变细节)、[多区块拼接、远景替换、分区图、跨区预读、分帧准备与纹理解码复用](regions.md)、[跨区复用 glTF 文档和顶点数据](regions.md#跨区复用模型)、[按层或按瓦片流送贴图、GPU 页表与局部回收](mip-streaming.md) | [分段接缝](detail.md#一条长边连接多条短边)可将长边接到多条短边，目前端点须落在边长的 1/8 网格上。仍需控制长路线中应用脚本数据的内存预算并统一各后端的可见性反馈。当前已能[复用光追加速结构](regions.md#跨区复用光追加速结构)及[共享构建缓存](build-cache.md) |
| 画面 | Linux 完整版支持 Embree CPU、Vulkan 光追管线与计算路径。可检查 [HDR 环境](../tests/cli/dome.py)、[降噪](../tests/cli/photo.py)、[OpenEXR 原片采集与重放](film.md)、[运动模糊](../tests/cli/shutter.py)、[烘焙光照](../tests/cli/bake.py)和[加载后的照明](../tests/portable/panorama.py)。[轻量版 GPU 摄影](photography.md)支持最高 4K 独立分辨率、多次反弹、对焦及降噪 | 需要在目标独显、集显实测性能、显存、驱动和长时间稳定性。[轻量版常规帧](live-rays.md)使用 WebGPU、Vulkan 计算光追或 CPU 光追，[浏览器 CPU 光追](web-workers.md)可并行，仍需针对各设备测量实时帧率和线程开销 |
| 动画、声音、过场 | [动作匹配](matching.md)、[多目标 IK](rigging.md#同时控制双手和双脚)、[骨骼混合、重定向、口型、分页音频和多声道空间混音](audio-animation.md)，[时间轴、事件与字幕](cinematics.md)，[动画状态机、过渡编辑和骨架预览](motion.md)、[过场时间轴](ide-cinema.md#过场时间轴)和[浏览器视频导出](video.md#在浏览器导出过场) | [曲线编辑器](ide-cinema.md#曲线编辑)支持镜头、物件、调色、灯光与材质。[分层状态机](motion.md#分层状态机)支持骨骼掩码与同步事件。[录音和剪辑](ide-cinema.md#录音与音频剪辑)支持语音入轨。[多轨混音与总线自动化](soundtrack.md)可驱动影片与游戏。复杂的音频图、实时设备路由和录音棚协作仍需扩展 |
| 模拟 | 完整版提供 Jolt、布料和水面模拟。[多高度场分页](detail.md#创建高度场)支持独立更新、总预算和[跨分辨率边界缝合](detail.md#连接相邻地形)。[共享刚体求解器](audio-animation.md#物理与特效)可跨端复用，支持盒、球、胶囊体的直线连续碰撞和[第一人称移动、台阶、斜坡与视线查询](first-person.md)。[网格与多边形导航](navigation.md)支持[按场景碰撞体烘焙障碍](navigation.md#从场景生成导航)、glTF 导出、多层行走面、坡道、单向与双向连接、分帧寻路、[分层避让与落点检查](navigation.md#局部避让)和[离线路径检查器](navigation.md#离线检查器) | 需验证极端尺度、高速旋转与跨端长时间回放。[2048 人压力测试](performance.md#bid-人群避让)覆盖密集交叉移动。拥堵处理需结合游戏的排队规则。[地形编辑](landscape.md)可生成带坡度、水线和树木障碍的导航。多楼层环境需核对净空与过渡连接 |
| 角色技能 | [技能系统](abilities.md)支持资源消耗、冷却、持续效果、[区域命中与目标免疫](flux.md)、场景绑定、AI 读取和输入纠错。可以在编辑器单步模拟并观察实际游戏状态 | 跨角色的持久化、服务器同步和授权策略需要按项目实现和验收 |
| 联机 | [信标庭院与联机接口](networking.md)支持开发房间、服务器积分移动、本地移动预测、输入确认、快照插值、服务端双信标判定和断线回收 | [对战测试](networking.md#回滚和延迟补偿)已有有限窗口回滚、命中补偿、房间匹配和本地记录。通用实体复制、跨区调度与账号服务仍有缺口 |
| 调试 | [在工作台捕获游戏帧](studio.md)、[离线放大检查原片与像素](film.md#离线检查页)、[成片截图差异与 CI 判定](film.md#截图回归检查)、[脚本条件断点和观察](script-debug.md)、[帧冻结、单步、场景树、像素检查、性能轨迹和离线报告](debugging.md)，网页可导出 GPU 时间、几何缓存指标和光追拾取结果。桌面轻量版可导出逐帧主机时间，桌面轻量版与网页版可切换材质与几何调试视图，固定时钟回放可重现输入 | 本机编辑器支持[跨文件语句单步与变量观察](script-debug.md#语句单步)。原生客户端保留具名检查点。脚本可查看调用栈并[在暂停时修改变量](script-debug.md#修改暂停点的运行值)。[崩溃符号化](crashes.md)支持本机归档。跨机收集和 GPU 硬件计数器仍需扩展 |
| 交付 | [本地发布工作台](studio.md)支持环境检查、取消、版本记录与校验。[Web、Windows、Linux](portable.md)、[ARM64 轻量 SDK 和交叉构建](arm64.md)、[MP4、WebM](video.md)、[存档升级与回退](saves.md)和[签名 MSI、DEB 安装包](installers.md)。可核对[独立包搬迁和跨端回放](../tests/portable/meridian.py) | 需要发行方证书、Windows 真机安装及升级验收、商店渠道接入、[差分补丁](studio.md#从历史构建创建差分更新)部署和各游戏历史存档的兼容测试。移动浏览器触控不代表已有 Android、iOS 或主机原生发行包 |

[引擎安装与 SDK 检测](setup.md)、[静态网页发布](preview.md)有独立的构建和验收流程。引擎候选版与面向玩家的单个游戏安装包分别验证。

## 建议的发版检查

1. 固定引擎提交、Bid 工具链、游戏工程和资产版本。根据目标运行 `tenon doctor --target all` 和 `tenon doctor --target video`，前者不检查 FFmpeg。编译器可用不代表显卡驱动或音频设备可用。
2. 在干净目录构建，运行通用回归和真实浏览器、桌面、视频用例。查看 CTest 的跳过列表。需要硬件验证的后端应记录 `tenon --list-devices`，保留所选设备、驱动和运行日志，显式指定后端排除自动回退。
3. 选择一段可重复的演示输入。覆盖角色近景、遮挡变化、场景切换和密集交互。验证不同渲染帧率下事件顺序、音画长度、存读档和终局状态。回放文件只记录操作，升级游戏逻辑后需要重新验证。
4. 在安装目标运行时的干净机器上解包启动，移动安装位置后再测一次。测试离线 HTML 和 HTTP 目录两种入口，清空站点数据后验证首次启动。桌面端还应覆盖无写权限安装目录、显示器切换、窗口恢复和不同手柄。
5. 用真机采样首帧等待、连续游玩时的帧时间分布、内存峰值与功耗。根据具体游戏设定预算。以[阶段计时](performance.md)定位瓶颈，保留前后相同分辨率、输入和场景下的轨迹。
6. 复核自己的游戏素材授权，把署名、依赖许可证和游戏一起分发。交付前记录每个文件的 SHA-256，将调试报告、录制输入和开发日志与玩家下载内容分开。

## 设备验收记录

用 `tenon qualify run` 启动硬件检查。默认运行本机完整客户端，加 `--client` 可同时检查指定轻量版游戏的录制、回放、截图、离线混音与 GPU 帧记录。每次指定新的输出路径，`--build` 可选用本次构建的版本号。各端需使用相同标识，正式验收时保留每份二进制和报告的校验值。

```sh
tenon qualify run --build demo-1 --client ./linux/bin/game-live -o Linux.json
tenon qualify run --device 0 --require rtx --require dlss --build demo-1 -o Nvidia.json
tenon qualify kit -o Tenon-Check.zip
tenon qualify kit --client ./windows/game.exe --build demo-1 -o Windows-Test.zip
tenon qualify report Linux.json Nvidia.json Windows.json Android.json -o Matrix.html
```

- `--require` 可多次使用。任一检查失败会令命令返回 1。未覆盖必测项目时返回 77。未指定任何必测项时，可查看记录中的待验项目。借助 `--require windows --require windows-gpu` 可单独检查 Windows 桌面出包。发布检查只接受同一版本号的汇总，报告只读本地记录，依赖可信的测试流程。
- 制作带客户端的测试包需要 Windows 导出的 MinGW 工具链。必须指定干净的导出目录中的 game.exe，保留许可证和流送页。打包时检查页面清单和摘要，并拒绝存档、私钥和额外文件。解压后双击 TenonCheck.exe 即可验收，无需安装 Python。在 Test-* 目录查看 Report.html，把 record.json 与其他设备记录汇总。命令行和离线矩阵都验证录制、截图、帧数及前置测试。摘要用于比对版本，报告本身没有数字签名。
- [保留原生 1080p 截图并检查跨端回放差异](../editor/qualification/README.md#比较跨端截图)支持将测试目录带回 SDK，核对录制、四帧轨迹、内部光线数、画面档位与 PNG 摘要。用 `run --evidence --full-hd` 采集，`qualify compare` 可以对 CPU、Vulkan 计算光追和 DLSS 分别设置回归检查。跨版本画面对照和同版本真机验收分开判定。
- [导出游戏的 NGX 验收](live-dlss.md#实机验收)使用 `--client FILE --live-suite`，证据记录为 `live-*`，需要原生桌面系统和兼容显卡。
- 完整客户端的 NVIDIA 测试显式要求支持 KHR 光追的物理 GPU 和厂商 ID，通过 3 帧 CPU 基准对照后，再在启用 NGX 的构建上执行 DLSS 测试。NGX 适配器在评估和输出回读完成后才记录本帧成功。需完成一次重置和两次连续重建，并验证 1920 × 1080 PNG。没有兼容设备的结果保留为待验。
- `kit` 打包了 Python 3.9+ 采集脚本、离线矩阵、[使用说明](../editor/qualification/README.md)。Windows 可以直接用 `py -3 qualify.py run --client .\windows\game.exe --build demo-1 -o Windows.json`。实际检查在本机临时目录中执行，输出记录包含设备信息和测试程序摘要。关闭游戏后再进行测试。Windows 经 Wine 运行时会单列。
- 网页在 HTTPS 地址加 `?qualify=1&build=demo-1`。完成触控拖动、旋转、手柄输入与重连，试听时先降低音量，确认游戏声音及左右声道。只有实体设备操作员确认后才记录通过。浏览器自动化与软件适配器可提供复现资料。浏览器无法独立鉴别所有模拟环境，人工验收时请记录设备型号和浏览器版本。普通网页不显示验收入口。

## 本轮验证条件

- 本地 Linux x86-64，分别构建开启 Vulkan 和可选原生预览的版本，以及关闭两者的 CPU 版本。CPU 版本仍有负责求交的 Embree 原生库，Bid 编译器和运行时保持原样。
- ARM64 的交叉编译流程覆盖 SDL3、移包、DEB、光追截图和混音。QEMU 的程序执行与 Xvfb 的窗口测试均不能代替 ARM64 真机验收。
- 图形测试含 llvmpipe 软件 Vulkan 和 Chrome 的 SwiftShader WebGPU。Windows x86-64 构建通过 Wine 启动。在这些条件下通过的测试只能说明特定后端或代码路径可用。
- 仍需在原生 Windows、代表性 GPU、移动端浏览器、实体音频设备和目标商店环境验收。可选 NGX/DLSS 需要相应 SDK 和设备，见[重建接口](upscaling.md)。
