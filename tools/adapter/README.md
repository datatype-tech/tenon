# Tenon DLSS · 本机构建工具

该工具用于开发者在自己的电脑上生成与 Tenon 0.4.0 配套的 Vulkan 适配器。玩普通模式的游戏无需使用。构建程序可以离线运行，随附 Tenon 接口源码和 Vulkan 头文件。请自行准备获准使用的 [NVIDIA DLSS SDK](https://github.com/NVIDIA/DLSS/releases/tag/v310.9.16) 和自己的 NGX 项目 UUID。不要选择来历不明的 SDK。工具和安装包均不提供 NVIDIA 文件。

1. 解压缩。Windows x64 双击 `TenonDLSS.exe`，Linux x86-64 执行 `./TenonDLSS`。若解压程序未保留权限，先用 `chmod +x TenonDLSS`。界面使用本机浏览器，支持简体中文和英文。
2. 在 Windows 上准备 Visual Studio 2022 的「使用 C++ 的桌面开发」和 Windows 10 或 11 SDK，建议使用更新的 v143 工具集。可使用 Build Tools。如自动检测失败，从 x64 Native Tools 命令行启动。Linux 需安装 C17 和 C++17 编译器、链接器及系统开发头文件。
3. 选择含有 `include` 和 `lib` 的 NVIDIA SDK 根目录。使用你的项目 UUID，指定一个可写的输出目录，点击「构建适配器」。已存在的同名文件会被保留，请为不同项目选择不同目录。不要将工具生成的文件直接写入已校验的游戏安装目录。
4. 为目标电脑准备匹配的驱动和获准使用的 NVIDIA 特性库。Windows 还需可用的 Visual C++ x64 运行库。可在启动游戏库之前设置 `TENON_NGX_RUNTIME_DIR` 指向本机特性库绝对路径。
5. 打开 Tenon 游戏库，点击顶部芯片图标，选择新生成的 `tenon_ngx.dll` 或 `libtenon_ngx.so`，核对校验值并运行设备检查。请勿在该处选择 NVIDIA 特性库。可把设备检查报告拖到编辑器对比。构建成功只说明模块已生成，实际可用模式以 RTX 设备测试为准。

图形界面仅监听随机本机回环地址，关闭按钮会停止服务。手动关闭浏览器后服务会在空闲 15 分钟后结束。SDK 路径可由 `TENON_DLSS_SDK` 或 `DLSS_SDK` 指定。项目标识会进入输出模块，临时头文件随本次构建目录清理。工具不保存项目清单。不要向他人发放未经授权的适配器或运行库。

## Tenon DLSS local builder

This optional developer tool builds the Tenon 0.4.0 Vulkan adapter. It includes the Tenon bridge sources and Khronos headers. Supply your own authorized NVIDIA DLSS SDK, NGX project UUID and matching feature libraries. The program does not download dependencies. Choose a trusted SDK and compiler. A normal game launch requires none of these tools.

1. Extract the archive. Run `TenonDLSS.exe` on Windows x64 or `./TenonDLSS` on Linux x86-64. If the executable bit was lost, run `chmod +x TenonDLSS`. The local browser window has a language menu.
2. Windows requires a recent MSVC v143 C++ desktop toolset and a Windows 10 or 11 SDK. Build Tools are sufficient. A configured x64 Native Tools prompt works when automatic detection is unavailable. Linux requires C17 and C++17 compilers, a linker and system development headers.
3. Choose the NVIDIA SDK root containing `include` and `lib`. Enter your NGX project UUID and select a writable folder outside the installed games. Build creates one adapter. Use a separate folder for each build. Existing adapters are never overwritten.
4. Set up supported drivers and authorized NVIDIA feature libraries and, on Windows, the Visual C++ x64 runtime. Optionally set `TENON_NGX_RUNTIME_DIR` to the absolute directory containing the feature libraries before launching Tenon Games.
5. Select the chip icon in the game library and choose the generated `tenon_ngx.dll` or `libtenon_ngx.so`. Confirm the digest, then run device checks on a supported RTX GPU. Feature availability and performance require hardware verification. You can import the resulting report in the editor.

The app only listens on a random loopback address. The close button stops the service. Closing just the browser leaves it running for up to 15 idle minutes. The generated module contains your identifier. The temporary project header is removed on normal completion. Check the applicable distribution terms before sharing any module.

## From the game library

When packaged with the games, choose **DLSS adapter** and **Build adapter** in Tenon Games. The library checks the installed builder against its package digest and opens a local window. Finish the build, then use **Choose file** and **Device check** in the library. Installing the helper does not install the NVIDIA SDK, a project identifier or an NVIDIA runtime.

## Console

Use `--inspect` to see platform and toolchain detection. Set `TENON_NGX_PROJECT_ID` in the build environment for the following commands. Both return JSON and use a nonzero exit status on failure. The GUI always asks for the project identifier.

```sh
./TenonDLSS --check --sdk "$DLSS_SDK" --output "$HOME/Tenon NGX"
./TenonDLSS --build --sdk "$DLSS_SDK" --output "$HOME/Tenon NGX"
```

```powershell
& .\TenonDLSS.exe --check --sdk $env:DLSS_SDK --output "$HOME\Tenon NGX" | Out-Host
& .\TenonDLSS.exe --build --sdk $env:DLSS_SDK --output "$HOME\Tenon NGX" | Out-Host
```

## Packaging from the Tenon source tree

Use the repository's Linux packaging environment with Go 1.25, Python, the pinned Vulkan-Headers checkout, MinGW windres and the icon dependencies used by Setup. No NVIDIA SDK is needed to package the tool.

```sh
python3 tools/adapter/package.py --vulkan "$VULKAN_HEADERS" --platform linux --output Tenon-DLSS-Tools-Linux-x64.zip
python3 tools/adapter/package.py --vulkan "$VULKAN_HEADERS" --platform windows --output Tenon-DLSS-Tools-Windows-x64.zip
```
