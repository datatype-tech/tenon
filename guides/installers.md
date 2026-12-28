# 从发布目录生成安装包

在 Ubuntu 24.04 上安装打包依赖，然后使用同一份发布目录生成 Windows x64 MSI 和 Linux amd64 DEB。单独传入 [Linux ARM64](arm64.md) 包并选择 `--target linux` 时，打包器从 ELF 头确定架构，生成 `_arm64.deb`。打包阶段只读取发布目录，输出目录必须是新路径。

```sh
sudo sh tools/install-ubuntu.sh --ship
tenon package Yard --target all -o Yard-release
tenon ship Yard-release --id studio.yard --name "信标庭院" --publisher "Studio" \
    --email dev@example.org --version 1.2.0 -o Yard-installers
```

也可单独指定 `--target windows` 或 `--target linux`，输入可以是对应平台目录。Linux 接受完整运行时、仅轻量游戏或包含两者的组合包。打包工具依次检查流送索引、资源块内容、启动程序和许可证目录。生成安装包后重新解包，逐个比对文件内容，全部成功才提交输出目录。失败不会替换已有发行物。

- Windows 产物为 `tenon-studio.yard-1.2.0-x64.msi`。安装到系统的 64 位 Program Files，在开始菜单创建快捷方式。安装需要相应的系统权限。在“已安装的应用”里卸载。测试时可以用 `msiexec /i 文件名.msi /qn` 和 `msiexec /x 文件名.msi /qn`。
- Linux 产物为 `tenon-studio.yard_1.2.0_amd64.deb`。用 `sudo apt install ./tenon-studio.yard_1.2.0_amd64.deb` 安装，从游戏菜单或 `/usr/games/tenon-studio.yard` 启动。有轻量播放器时默认启动它，完整客户端仍位于 `/opt/tenon/studio.yard/bin/game`。用 `sudo apt remove tenon-studio.yard` 卸载。发布前替换示例的包维护者邮箱。
- `SHA256SUMS` 列出本次安装包的文件名和摘要。未提供签名配置时，命令会清楚标出未签名的产物。Windows 快捷方式指定安装用户本地应用数据目录下的 Tenon 子目录，Linux 无参数启动器使用 XDG 数据目录下的 tenon 子目录。直接执行二进制时可以自设 `--save-dir`。卸载不删除外置存档。项目应在升级时主动处理[存档迁移](saves.md)。

同一个游戏保持 `--id` 不变，换版本递增 `--version`。ID 以小写字母开头，允许小写字母、数字、句点和连字符。版本按 [Windows Installer ProductVersion](https://learn.microsoft.com/en-us/windows/win32/msi/productversion) 的三段整数处理，最大值为 `255.255.65535`。打包器按 ID 保留同一升级系列，按 ID 和版本生成产品标识，使用[主升级表](https://learn.microsoft.com/en-us/windows/win32/msi/major-upgrades)识别旧版。修改游戏文件后也应递增版本。中文显示名会写入安装数据库和快捷方式，工具在签名前检查[数据库代码页](https://learn.microsoft.com/en-us/windows/win32/msi/-forcecodepage)转换后的文本。

## 签名并验证

```sh
tenon ship Yard-release --id studio.yard --name "信标庭院" --version 1.2.0 \
    --publisher "Studio" --email dev@example.org --require-signed \
    --pfx "$SIGNING_DIR/game.pfx" --pass-file "$SIGNING_DIR/passphrase" \
    --timestamp "$RFC3161_URL" --gpg-key "$RELEASE_FINGERPRINT" -o Yard-signed
```

- Windows 用 [osslsigncode](https://github.com/mtrojnar/osslsigncode) 先签暂存的 `game.exe`，再签包含它的 MSI。对两者分别验签。用 `--ca` 指定验证链的 PEM 信任文件。可选的 `--timestamp` 只使用发行方提供的 RFC 3161 时间戳地址。证书和口令文件必须在发行目录之外。口令只从文件读取。
- `--gpg-key` 需要本地 GnuPG 环境里可签名的完整密钥指纹。生成独立的 `SHA256SUMS.asc` 后再核对签名指纹。Linux DEB 使用外部清单签名，分发到 APT 仓库时还要按仓库要求签署索引。
- `--require-signed` 对所有平台要求签名清单，包含 Windows 时还要求 EXE 和 MSI 的 Authenticode 签名。打包前应确认签名服务或本地签名代理可用。验证下载件时先从发行方的独立渠道核对公钥指纹，在安装包目录执行 `gpg --verify SHA256SUMS.asc SHA256SUMS` 与 `sha256sum -c SHA256SUMS`。

`ctest --test-dir build -R '^package.installers$' --output-on-failure` 在构建机启用 `--portable --ship` 后覆盖临时自签证书、两次 Authenticode 验签、OpenPGP 清单、错误口令、损坏索引、文件校验和中文安装信息。测试签名仅用于隔离测试，公开发行仍需要发行方证书和原生系统验收。
