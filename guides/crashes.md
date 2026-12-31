# 在本地定位 Linux 播放器崩溃

验收机器可以把故障发生时的指令地址保存到一个小文件。用同一构建的私有符号，在开发机离线解析函数、源文件和行号。捕获默认关闭。播放器和解析器都不会上传报告，符号服务器的自动下载也已关闭。

## 给每个候选版本留一份符号

从有 Linux 开发工具的主机导出轻量版。`TENON_SYMBOL_DIR` 必须是项目外的绝对路径，放在受限目录中。目录中的 `.debug` 含有实现细节，须与给玩家的包分开保管。

```sh
install -d -m 700 "$HOME/tenon-private/symbols"
TENON_SYMBOL_DIR="$HOME/tenon-private/symbols" \
  tenon build Observatory --target linux-live --release
```

同样适用于 `linux-arm64`。出包时先按 ELF Build ID 保存调试符号，再剥离客户端符号，复查文件 ID。若同一 ID 的归档内容不同，构建会中止。普通导出无需符号目录。C/C++ 主机代码保留行号，Bid 通常只能定位到函数。内联、尾调用和静态库的调试信息会影响结果。

完整版可先用 `-DCMAKE_BUILD_TYPE=RelWithDebInfo` 编译，**在剥离之前**归档将要分发的程序和库。根据实际产物名称选择路径。只接受带 GNU Build ID 的 Linux x86-64 或 AArch64 ELF 文件。

```sh
tenon crash symbols build/bin/tenon build/lib/libtenon_native.so \
  -o "$HOME/tenon-private/symbols"
```

跨架构归档和解析需要对应的 `objcopy`、`addr2line` 或 LLVM 等效工具。归档、导出和捕获应记录在同一份版本清单中。另一个版本即使源代码相同也可能有不同的构建 ID。

## 让验收机记录崩溃

```sh
install -d -m 700 "$HOME/tenon-private/captures"
TENON_CRASH_DIR="$HOME/tenon-private/captures" \
  ./Observatory/build/linux-live/game
```

目录必须已存在，使用可写绝对路径，最后一级不能是符号链接。只给要测的进程传入环境变量。正常退出不写文件。出现 `SIGSEGV`、`SIGBUS`、`SIGABRT`、`SIGFPE` 或 `SIGILL` 时尝试以 `0600` 创建唯一的 `.tncrash`，然后继续交由系统处理终止信号。系统自身的 core dump 设置独立于此功能。

每个文件含架构、信号、至多 64 个位置和结束标记。位置只含模块短名、构建 ID 和链接时的虚拟地址。没有内存转储、局部变量或完整的路径。模块名和报告文件名仍然可能属于内部信息。

- 主机编译时能找到 `libunwind.h`，且运行机有兼容的 `libunwind.so.8` 时，额外记录调用栈。完整版可在 CMake 配置 `TENON_UNWIND_INCLUDE`。轻量版使用目标编译器的包含路径。缺少任一项时只记录中断指令。
- 模块索引在启动时生成。之后动态加载的驱动或插件可能显示为 `unknown`。已占用的信号处理器保持原样。备用信号栈只安装在启动线程。栈损坏、磁盘满、立即杀进程等情况可能导致记录不全或无法写入。
- 无法用该流程捕获 Windows 异常、浏览器退出、GPU 挂起或普通脚本报错。还要结合[帧跟踪](debugging.md)和[脚本调试](script-debug.md)复现。

## 汇总和验收

```sh
tenon crash report "$HOME"/tenon-private/captures/*.tncrash \
  --symbols "$HOME/tenon-private/symbols" --require-symbols -o review.html
```

每批至多 256 份。可重复传入 `--symbols` 或通过 `--image` 指定匹配的未剥离文件。解析按架构和构建 ID 查找，不按报告提供的模块短名打开文件。输出默认写到终端，`--json` 适合脚本读取。`-o` 支持新建 `.html`、`.txt` 或 `.json`，已有文件受保护。

同一架构、信号、构建和焦点地址的报告归在一起。焦点优先取应用或引擎的第一帧，缺失时取中断位置。开启 `--require-symbols` 后，只要一份记录缺少结束标记，或焦点函数未解析，报告仍会输出，命令返回 77。其他库缺符号会显示未解析。格式错误、错配或输出失败返回 2。
