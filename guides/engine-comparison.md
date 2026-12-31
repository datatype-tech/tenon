# Tenon 与 UE5 的制作流程对照

用同一项制作任务比较工具。每行链接到 Epic 的对应功能和 Tenon 的实际入口。相近的使用场景可能采用了不同的数据结构和算法。以下范围不代表项目格式、插件、画质、性能或平台认证可以互换。

## 编辑与内容制作

| 制作任务和 UE5 参照 | Tenon 可执行的工作 | 剩余差距 |
| --- | --- | --- |
| [蓝图可视化脚本](https://dev.epicgames.com/documentation/unreal-engine/blueprints-visual-scripting-in-unreal-engine)、[蓝图调试](https://dev.epicgames.com/documentation/unreal-engine/blueprint-debugging-example-in-unreal-engine) | 用[规则图](visual-rules.md)连接输入、触发器、变量和动作，使用[数值、开关、摇杆轴的 28 种运算及数据连线](visual-rules.md#用计算连线控制冲刺)，可创建[支持 1 至 8 个输入、命名实参、默认值和局部变量的函数](visual-rules.md#复用函数)和节点断点，能[回看每次调用、逐步检查局部变量](visual-rules.md#逐步回看模拟)，用 [Bid 调试器](script-debug.md)设置断点、查看调用栈和修改局部值 | 规则图面向固定事件和动作，尚无任意类型反射、组件继承、通用节点编译及插件节点生态 |
| [材质实例](https://dev.epicgames.com/documentation/en-us/unreal-engine/instanced-materials-in-unreal-engine) | [关联材质实例](surfaces.md#在关卡中创建材质实例)按名称覆盖图常量和表面参数，支持[最多八层派生](surfaces.md#在多个关卡复用子材质)、[替换六种静态图片及调整透明度和透光色](material-instances.md)、逐项恢复继承、分屏对比与多物体绑定。[可视化规则和 Bid](surfaces.md#用游戏逻辑改变材质)可在运行时[改变材质图的数值和颜色并更新受影响的贴图](material-inputs.md)、驱动 15 个表面通道或[切换物体的整套材质和贴图](surfaces.md#切换整套材质)，也能在五个[独立贴图槽](surfaces.md#切换单个贴图槽)切换静态与 TVT 虚拟贴图、共用驻留页和采样反馈 | 材质图更新需要 CPU 重新烘焙，运行时尚不能改连线、绑定任意着色器参数或编译通用着色器图 |
| [多人编辑](https://dev.epicgames.com/documentation/unreal-engine/multiuser-editing-overview-for-unreal-engine) | 用[共享草稿](team.md)查看成员选择、撤销自己的操作，跨工作目录审阅三方合并 | 在线会话限同机，尚缺跨主机事务、权限与长时间协作恢复 |
| [Sequencer 材质动画](https://dev.epicgames.com/documentation/unreal-engine/animate-materials-in-unreal-engine-cinematic) | [影片属性轨](material-inputs.md#用时间线改变釉色)能从共享材质和实例读取图节点数值、整组 RGB 和单个分量，支持曲线编辑、跳帧、倒放、逐帧渲染及冲突检查。[影片材质集合](material-inputs.md#同时改变多份材质)允许多个实例共用一条曲线 | [切换轨](ide-cinema.md#按关键帧切换材质)按网格生效，尚缺按导入模型的单独材质元素切换，以及可跨影片复用的全局参数集合资产 |
| [Landscape](https://dev.epicgames.com/documentation/unreal-engine/landscape-outdoor-terrain-in-unreal-engine)、[道路样条](https://dev.epicgames.com/documentation/unreal-engine/landscape-splines-in-unreal-engine)、[程序化生成](https://dev.epicgames.com/documentation/unreal-engine/procedural-content-generation-overview) | [地形编辑器](landscape.md)雕刻高度场、[绘制多层材质](landscape.md#绘制地表材质)、铺路、用[散布规则图](landscape.md#编辑散布规则)组合 13 种节点并预览落点、生成水面与导航，在工程里直接试玩 | 跨资源程序化几何生成、地下洞穴、高分辨率纹理分层和大规模分区协同编辑仍有限 |
| [World Partition](https://dev.epicgames.com/documentation/unreal-engine/world-partition-in-unreal-engine)、[分区 HLOD](https://dev.epicgames.com/documentation/unreal-engine/world-partition-hierarchical-level-of-detail-in-unreal-engine) | [自动分区](partition.md)按实体树包围盒划分静态场景，从原始网格烘焙最多四级远景 GLB，跨越距离与裁剪边界时回退到更细层级。[多来源流送](regions.md#多来源流送)按优先级处理最多 16 个位置及预测，在编辑器模拟请求、查看资源预算并导出 Bid。[切区时恢复](regions.md#切区时保留实体状态)最多 512 个同名实体的局部或世界变换和显隐，支持[恢复刚体运动](region-motion.md)和[迁移运行时创建的图元](region-motion.md#跨区生成物体) | 单个世界只激活一个场景，[接边](detail.md)支持八等分网格上的不同跨度，跨区迁移任意实体树、关节与接触缓存和多人分层管理仍需扩展 |
| [Common UI](https://dev.epicgames.com/documentation/unreal-engine/common-ui-plugin-for-advanced-user-interfaces-in-unreal-engine) | [HUD 编辑器](hud.md)与[输入处理](ui.md)提供锚点、按键、触控、手柄、文本输入和[按钮焦点与导航预览](hud.md#用键盘和手柄操作按钮) | 任意控件组合、辅助技术、跨面板焦点管理、复杂本地化和按各主机规范适配仍需逐项验证 |

## 渲染、模拟与表演

| 制作任务和 UE5 参照 | Tenon 可执行的工作 | 剩余差距 |
| --- | --- | --- |
| [虚拟纹理流送](https://dev.epicgames.com/documentation/en-us/unreal-engine/streaming-virtual-texturing-in-unreal-engine)、[运行时虚拟纹理](https://dev.epicgames.com/documentation/en-us/unreal-engine/runtime-virtual-texturing-in-unreal-engine) | [TVT2](mip-streaming.md#虚拟贴图瓦片) 将离线烘焙的图像拆成 64 × 64 瓦片，按投影和采样反馈调度，缺块时回退到常驻层。运行时能换绑五个贴图槽，跟随材质查看请求和预算 | 目前依赖预烘焙的 TVT 图像，尚无按需在 GPU 中生成地表着色数据的通用运行时虚拟纹理缓存 |
| [Nanite](https://dev.epicgames.com/documentation/unreal-engine/nanite-virtualized-geometry-in-unreal-engine) | [虚拟网格](virtual-mesh.md)支持本机与网页按部件制作、逐页检查、跨实例按屏幕误差分配预算，[纹理](mip-streaming.md)按页反馈。Vulkan 光追复用加速结构 | 仍受 CPU 调度和场景结构约束，缺少同等规模的 GPU 驱动微多边形剔除与光栅化验证 |
| [Lumen](https://dev.epicgames.com/documentation/unreal-engine/lumen-global-illumination-and-reflections-in-unreal-engine)、[虚拟阴影贴图](https://dev.epicgames.com/documentation/unreal-engine/virtual-shadow-maps-in-unreal-engine) | [实时光追](live-rays.md)、[辐照度](irradiance.md)、[节点材质](material-graphs.md)及[摄影模式](photography.md)覆盖即时预览、烘焙和离线输出 | 动态全局照明的大场景复用、复杂透明、动态阴影预算与材质实时编译仍需提升 |
| 桌面重建与呈现 | [完整客户端](dlss.md)与[导出游戏](live-dlss.md)接入超分、DLAA、光线重建、帧生成和低延迟，支持[同草稿多档实测](frame-comparison.md#对同一份草稿实测多个后端)及[逐次提交和显示间隔检查](debugging.md#检查真实帧和生成帧的显示节奏)。[离线游戏库](live-dlss.md#在游戏库检查设备)能按画质、重建与帧生成设置批量检查四、五、七或二十项并导出报告，通过系统文件选择器为本次会话指定适配器，使用[固定演示](benchmark.md#批量对比)对比一次原生基准与最多 20 个已检查配置，并按帧匹配显示和低延迟报告 | 可选 NVIDIA 模块需另建，自动倍率由 Tenon 控制。需要 RTX 真机验证支持矩阵、时延、拖影和切镜稳定性 |
| [Niagara](https://dev.epicgames.com/documentation/unreal-engine/overview-of-niagara-effects-for-unreal-engine) | [特效编辑器](particles.md)可调发射、曲线、碰撞、事件和体积粒子，在编辑器预览并跨端重放 | 共享模拟有固定池上限，通用 GPU 模拟、海量粒子、多级模块图和复杂流体耦合未覆盖 |
| [物理资产](https://dev.epicgames.com/documentation/unreal-engine/physics-asset-editor-in-unreal-engine)、[Chaos 破坏](https://dev.epicgames.com/documentation/unreal-engine/chaos-destruction-in-unreal-engine) | [物理编辑器](physics.md)调整关节、限位、驱动、破断与布娃娃，连接动画和共享碰撞求解器 | 大规模断裂、碎块层级、复杂车辆和跨端精确物理同步仍需扩展 |
| [全身 IK](https://dev.epicgames.com/documentation/unreal-engine/control-rig-fullbody-ik-in-unreal-engine)、[运动匹配](https://dev.epicgames.com/documentation/unreal-engine/motion-matching-in-unreal-engine) | [状态机](motion.md)和[骨骼控制](rigging.md)支持分层、重定向、单链 IK、面部曲线和[最多八个末端的联合求解](rigging.md#同时控制双手和双脚)，可设[逐轴关节限制](rigging.md#只让肘部朝一个方向弯曲)。[动作匹配](matching.md)根据未来轨迹、关节位置和速度检索并混合片段，并支持[跨库检索](matching.md#关联和检索多个动作库)、[跨角色重定向](motion-transfer.md)、[斜坡和移动平台上的足部锁定](matching.md#足部锁定)及[五点检测](matching.md#检查脚底的五个位置)、[3 至 16 点鞋底轮廓](matching.md#自定义鞋底轮廓)和[逐脚前掌弯曲](matching.md#让前掌单独弯曲) | 跨骨架的自动链长补偿、多轴脚趾协同和连续曲面接触仍需扩展 |
| [MetaSounds](https://dev.epicgames.com/documentation/unreal-engine/metasounds-in-unreal-engine)、[电影渲染队列](https://dev.epicgames.com/documentation/unreal-engine/movie-render-pipeline-in-unreal-engine) | [时间轴](cinematics.md)与[多轨总线](soundtrack.md)可录制、剪辑、自动混音，[四路音轨及主输出处理](soundtrack.md#音轨独立处理)支持 11 种共用节点、并行分支和[总线间侧链压缩](soundtrack.md#对白自动压低背景声)，输出[视频](video.md)和[原片](film.md) | 任意信号源、跨机器渲染队列与影视制作管线整合仍待扩展 |

## 玩法、协作运行与交付

| 制作任务和 UE5 参照 | Tenon 可执行的工作 | 剩余差距 |
| --- | --- | --- |
| [行为树](https://dev.epicgames.com/documentation/unreal-engine/behavior-trees-in-unreal-engine)、[分区导航](https://dev.epicgames.com/documentation/unreal-engine/world-partitioned-navigation-mesh) | [黑板和行为树](visual-rules.md)、[导航与避让](navigation.md)涵盖坡度、净空和多层移动，[临时封路](navigation.md#移动障碍与临时封路)支持按高度和形状更新通行面、预览绕行。[高度场寻路](terrain-navigation.md)支持编辑器测量和运行时局部更新 | 多层导航面局部重烘焙、大规模感知调度及跨区导航切换仍需验证 |
| [Gameplay Ability System](https://dev.epicgames.com/documentation/en-us/unreal-engine/gameplay-ability-system-for-unreal-engine)、[Gameplay Effects](https://dev.epicgames.com/documentation/en-us/unreal-engine/gameplay-effects-for-the-gameplay-ability-system-in-unreal-engine) | [技能编辑器与 Bid 组件](abilities.md)支持整数属性、标签、消耗、蓄力和中断、叠层与周期效果、技能提示、行为树输入、按帧模拟和断点。角色可独立保存状态并对输入进行[预测与重演](abilities.md#多角色与输入确认)。[《熔核》](flux.md)演示弹丸飞行、多目标命中与护盾免疫 | 异步任务调度、网络授权策略和跨实体效果复制仍需项目实现 |
| [复制图](https://dev.epicgames.com/documentation/unreal-engine/replication-graph-in-unreal-engine)、[网络物理](https://dev.epicgames.com/documentation/unreal-engine/networked-physics-overview) | [房间服务和联机试玩](networking.md)支持匹配、输入确认、回滚、延迟补偿和本地记录 | 样例房间规则没有覆盖任意实体复制、技能状态的服务器校验、持久化世界和跨区域服务编排 |
| [Unreal Insights](https://dev.epicgames.com/documentation/unreal-engine/unreal-insights-in-unreal-engine) | [帧分析](debugging.md)、[按材质通道跟随虚拟贴图请求](mip-streaming.md#跟随材质通道)、[游戏库录制和分屏对比](live-dlss.md#在游戏库录制与回看)、[插帧时刻的原生重放](frame-comparison.md#对齐游戏时钟)、[实渲与插帧回看](dlss.md#离线回看帧序列)、[画面区域热图和命令行误差检查](frame-comparison.md)、[像素对照](film.md)、[符号归档](crashes.md)、[基准测试](performance.md)支持回归定位，[编辑器](benchmark.md#在编辑器对照报告)可匹配两份游戏库设备记录，或[分析最多 20 份基准测试](benchmark.md#按帧预算查找卡顿)，按实渲目标定位连续超时，支持单文件离线查看和摘要导出 | GPU 硬件计数器、内存分配全追踪、跨进程时钟对齐和大规模遥测服务仍有限 |
| [项目打包](https://dev.epicgames.com/documentation/unreal-engine/packaging-your-project) | [构建缓存](build-cache.md)、[发布工作台](studio.md)、[安装包](installers.md)、[差分更新](studio.md#从历史构建创建差分更新)和[验收矩阵](production.md)覆盖 Linux、Windows、Web | 各商店签名与发布、移动原生应用、主机平台和厂商认证需针对目标另行处理 |

## 如何复核

先用 `tenon init Island --template beacon` 和 `tenon editor Island` 检查[地形、导航和试玩](landscape.md)。再用 `motion` 模板[试走动作切换](matching.md#试一次走跑切换)，调整骨骼与约束，按[物理资产工作流](physics.md)导出。联机验收使用[信标庭院](networking.md)。每个目标记录构建、显卡、驱动、分辨率、输入回放和抓图。软件 Vulkan、Wine、测试适配器和离线样例有各自的覆盖范围，实机证据另存。
