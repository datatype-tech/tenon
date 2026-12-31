# 网页的多线程光追

WebGPU 仍用计算着色器在 GPU 上发射光线。启用工作线程后，浏览器的 Wasm 软件光追可把实时帧的主采样按扫描行分配给多个 Worker。F8 摄影在每次曝光中把采样和滤波分成两个阶段，每阶段分批处理互不重叠的像素块。用 WebGPU 玩游戏时也能并行拍照。

## 构建和预览

在游戏工程的 `main.bid` 旁放置 `tenon.workers`，内容为 1–8 之间的单个整数或 `auto`。数值是可启动的 Worker 上限，1 表示只发布单线程版本。工程没有该文件时沿用单线程打包方式，避免已有的发布目录自动多出一份包含资源的 Wasm。构建环境变量 `TENON_WEB_WORKERS` 可临时覆盖配置。

```sh
tenon init Lighthouse
printf '4\n' > Lighthouse/tenon.workers
tenon package Lighthouse --target web -o Web
tenon run Lighthouse --target web --release -- --port 8000
```

打开 `http://127.0.0.1:8000/?renderer=software&workers=4`，按 F3 查看 Wasm RT 的工作线程数。用同一分辨率和输入加 `workers=1` 做单线程对照。默认选择器最多用设备报告的逻辑核心数减一，最多 6 个，并遵守工程上限。手动指定可以达到 8 个。移动设备上要同时检查功耗、帧时间和后台恢复。

网页目录会包含常规的 `game.wasm`、启用共享内存时的 `game.parallel.wasm`、工作线程入口和宿主脚本。两份 Wasm 都包含嵌入资源，浏览器正常启动时只请求选中的一份。单文件 HTML 只嵌入常规版本，直接双击时使用单线程。流送资产仍按需取块。

## 成对测试包围盒

共享内存版的光线遍历用 WebAssembly SIMD 同时计算相邻子节点的进入和退出距离。普通 `game.wasm` 保留标量路径。浏览器会在下载共享模块前检查隔离、工作线程和 SIMD。SIMD 不可用时会选择普通模块，`document.querySelector('#tenon-game').dataset.workerFallback` 返回 `simd`。

从引擎源码根目录执行以下命令，先把标量版和向量版各自与逐三角形查询对照，再运行独立的遍历计时。建树后和移动顶点后各用 4,096 条射线检查命中、最近图元、距离及重心坐标。

```sh
python3 -B tests/portable/wasm_rays.py node --bench
```

在 Linux x86-64 上用 Node.js 24、Clang 18 与 WASI 运行，预热后每轮发射 327,680 条射线，交替执行，每组八轮的中位数分别为 266.2 和 209.7 毫秒。命中结果的校验值相同。这里只测加速树遍历和三角形相交。可用[实际游戏对照](build-cache.md#比较两个-web-导出)检查整帧结果。

## 复用网页资源

在需要复用模型、字体或纹理的发布构建中，可以把资源与 Wasm 代码分开。默认情况下，Wasm 仍内嵌资源。

```sh
TENON_WEB_WORKERS=auto TENON_WEB_BUNDLES=1 tenon package Lighthouse --target web -o SharedWeb
```

资源总量达到 192 KiB 后，打包器按文件边界拆分大资源，合并小文件。每个块上限 4 MiB。两个版本的 Wasm 共用 `pages/` 下相同的 `.tnb` 文件。保留整个输出目录，在 HTTPS 或本机回环地址上运行。加载器按真实解码字节更新进度，核对长度与 SHA-256 后写入内存。单文件 HTML 会内嵌这些块，离线时无需请求网络。

[试玩站构建脚本](preview.md)进一步按文件内容合并多个项目共用的块。使用普通目录部署时，各游戏使用各自的资源目录。模型流送的 `.tpg` 块继续按需读取。

## 部署

内置预览会为启用并行的目录返回隔离头。在自己的 HTTPS 服务器上，给游戏入口和相关子资源配置以下响应头，并保证脚本、Worker、Wasm 和资源可从同一来源加载。Wasm 的 MIME 类型为 `application/wasm`。若使用内容安全策略，允许同源 Worker、同源脚本和 WebAssembly 编译。自定义模板引入第三方资源时也要检查嵌入策略。

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

可在开发者工具中确认 [crossOriginIsolated](https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated) 为真。缺少隔离、浏览器不支持共享内存或 Worker 启动失败时，播放器会重新使用普通版本。`document.getElementById('tenon-game').dataset` 中的 `workers` 为实际线程配置，`workerFallback` 为回退原因，`workerPasses` 和 `photoPasses` 为累计并行批次数。F3 的 JSON 轨迹也会保存这三项计数。仅启动了线程池并不能说明某帧用到了 CPU 并行计算。

## 执行边界

- 游戏逻辑、分配器、网络、音频、文件、事件处理和 GPU 提交仍由主实例拥有。工作实例共享[线性内存](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WebAssembly/Memory)，各自有独立的 512 KiB 栈。共享版的内存上限为 2 GiB。
- 工作实例只执行光线采样或照片滤波，不调用宿主功能。移植新代码时不要在这些函数中加入内存分配、释放、修改全局场景或调用 Bid 脚本。主实例在所有行返回前挂起本次绘制，不阻塞浏览器事件循环。关闭摄影时会等当前批次完成再释放缓冲区。
- 运行中发生 Worker 异常时停止受影响的游戏，避免继续使用部分写入的累积结果。重新打开页面可指定 `workers=1`。线程数与性能并非线性关系，小分辨率下应比较调度成本。
- [浏览器回归测试](../tests/portable/threads.mjs)核对实时场景与界面两层的原始像素、TAA、F8 照片、取消曝光、单步恢复、隔离条件、SIMD 不可用、离线文件和 Worker 启动异常。用 `TENON_TEST_RENDERER=gpu` 额外检查 WebGPU 提交与完成。
