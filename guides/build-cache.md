# 在不同的工程副本之间复用编译结果

默认构建只读写工程自己的 `build/.tenon-objects/`。Web、Windows、Linux 轻量版和 ARM64 轻量版还可以共用一个目录。可以把目录设在本机磁盘，也可以挂载到多台构建机的同一个受信任文件系统上。Tenon 不启动网络服务。

```sh
export TENON_SHARED_CACHE="$HOME/.cache/tenon"
tenon build Game --target web --release
tenon cache stats --verify
tenon cache trim --budget-mib 4096 --dry-run
```

## 缩短 Web 调试构建

普通 `tenon build Game --target web` 对链接后的 Wasm 使用 Binaryen `-O1`。加 `--release` 时保留 `-O2`。本机一次测试中，《灯塔漫游》的单线程发布模块只改变这一步，优化时间从 65.3 秒缩短至 21.6 秒，峰值内存从约 506 MiB 降到 142 MiB。这段时间不含资源处理、编译、链接或浏览器启动。发布前应在目标设备上测实际帧率。

```sh
TENON_WEB_OPT_LEVEL=1 tenon build Game --target web --release
TENON_WEB_OPT_LEVEL=2 tenon build Game --target web
```

该变量只控制普通网页构建的 Wasm 优化步骤，接受 1 或 2。单线程和共享内存模块使用相同等级，优化器签名和参数参与缓存键。Bid、C/C++ 的编译等级不受影响。编辑器预览继续用 `-O1`。

## 比较两个 Web 导出

对同一工程分别构建两个版本，将包含 `index.html` 的目录放到 `/tmp/tenon-a` 和 `/tmp/tenon-b`。从引擎源码根目录运行[对照工具](../tests/portable/runtime_compare.mjs)。它只读这两个目录。运行需要 Node.js、Python 3 和 Chrome。

```sh
node tests/portable/runtime_compare.mjs /tmp/tenon-a /tmp/tenon-b 300 5 2 2 > frames.json
```

这里用《排练场》回放 300 步，每 5 步绘制一次，两个工作线程，跑两轮。参数依次为步数、绘制间隔、线程数和轮数。前两项相除必须得到 60，后两项默认为 1。需要并行时两边都要导出共享内存模块。

使用 448 × 252 输出、256 列光线和软件渲染。每轮按 ABBA 或 BAAB 顺序启动四个独立浏览器。忽略前十帧，从画面提交时间计算 50 个间隔的均值、中位数和 P95，单位为毫秒。`percent` 衡量两组单次均值的中位数之差相对 A 的比例，负值表示 B 间隔更短。该结果包括浏览器调度，无法直接推断纯 GPU 帧耗时。

工具核对实际步数、线程数、帧数、回放结果和末帧每层的尺寸及像素摘要。界面层可能完全透明，因此还会单独检查场景层。场景过于单一、演示依赖实时时钟或预期画面不同的工程不适合这项对照。

## 哪些东西会复用

- 项目的本地记录优先。缺失或校验失败时，才查找共享记录。共享命中后会向本地回填。两处都未命中则重新编译。日志分别统计主机对象的本地命中、共享命中和编译数量。
- Bid 编译键包括目标、优化等级、工具签名、依赖文件和模块清单。调试版还包括插桩器和生成对象所用的编译器。C 和 C++ 主机使用工具、参数、源文件、头文件和相关环境。开启共享后还检查预处理结果，包含系统头文件。要提高命中率，应统一工具链及 SDK 安装路径。
- 资源每次都重新打包。Web 的 Asyncify 使用整个链接后模块与优化器的签名。换一张贴图可能复用游戏代码，但必须更新包含这张图的最终文件。
- 在同一挂载点内用临时文件和原子改名发布单条记录。读取时边复制边核对 SHA-256。使用支持原子改名的存储。只允许可信构建机写入。校验值可发现损坏，不能证明来源。编译结果可能含有工程资源或文字，访问权限应与源工程相同。

## 只读消费和维护

- `TENON_CACHE_READ_ONLY=1` 仍会回填工程自己的缓存，但不会更新共享目录中的内容或时间。`TENON_NO_CACHE=1` 跳过两层记录的读写，适合做独立构建对照。清除 `TENON_SHARED_CACHE` 后恢复默认策略。
- `tenon cache stats --verify --json` 扫描 `tenon-build-v1/` 下的记录并检查地址和载荷。发现损坏返回 1。读写模式在下次需要该记录且本地未命中时会重新生成。
- `tenon cache trim --budget-mib 4096` 按记录时间从旧到新移除，直到扫描时的总量降至约 4 GiB。先加 `--dry-run` 预览所选条数与字节数。普通共享命中会更新时间。只读命中和本地命中不会更新时间。并发写入可能改变最后的占用量。
- 以上命令不清理工程目录、下载目录、源文件、构建产物或发行归档。完整 Linux 引擎的 CMake 构建继续使用各自的构建目录。

## 本机 Vulkan 管线缓存

完整 Linux 客户端和带 Vulkan 的便携播放器可以在进程之间复用驱动给出的管线数据。Linux 默认写到 `$XDG_CACHE_HOME/tenon-vulkan` 或 `$HOME/.cache/tenon-vulkan`，Windows 用 `%LOCALAPPDATA%\TenonVulkan`。以 `TENON_VK_CACHE_DIR` 指定可写的本机绝对目录。该目录和工程共享编译目录独立。

- 按设备和管线用途保存 `.tnpc`，单份驱动数据限 64 MiB。加载前会检查数据长度、校验值、设备标识、驱动版本、管线 UUID、指针宽度和着色器。目录不可用、缓存损坏、驱动拒收或只提供空头部时，可以继续创建管线。只读受信任目录里的文件。
- `TENON_CACHE_READ_ONLY=1` 阻止写入，`TENON_NO_CACHE=1` 关闭磁盘复用。`tenon cache trim` 仅管理共享编译结果。清理 Vulkan 数据可在退出后删除相应的 `.tnpc` 文件。
- `TENON_VK_CACHE_REPORT=1` 在退出时输出驱动数据量和创建统计。使用 `--trace` 可在[帧分析](debugging.md)中查看启动管线。根据 [Vulkan 规范](https://docs.vulkan.org/spec/latest/chapters/pipelines.html)，需要驱动给出有效的应用缓存命中标记才能确认命中。复用已启动的[编辑器渲染进程](ide.md)则会直接保留管线。
