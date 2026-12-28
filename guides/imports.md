# 按依赖增量导入资产

在另一个工程中复用原图和导入规则，可[随资源包迁移源文件](prefabs.md#一起迁移导入规则)。

游戏只需要烘焙结果时，把原图和模型放进工程根目录的 `sources/`。这个目录不随游戏分发。也可以把已有的 `assets/` 文件当作来源。不要把仍需分发的许可证放在 `sources/` 里。

在 `bid.mod` 旁创建 UTF-8 的 `tenon.imports`。例如下面的工程将叶片贴图烘焙成可按层流送的 TVT，把一个静态 GLB 压缩后再做几何分页，并从水平的行走面提取导航网格。

```json
{
  "schema": 1,
  "rules": [
    {"tool":"mipmap", "source":"sources/Leaf.png", "output":"assets/gen/Leaf.tvt", "space":"srgb"},
    {"tool":"meshpack", "source":"sources/Rock.glb", "output":"assets/gen/Rock.glb"},
    {"tool":"cluster", "source":"assets/gen/Rock.glb", "output":"assets/gen/Rock.tvg", "part":0},
    {"tool":"navmesh", "source":"sources/Floor.gltf", "output":"assets/gen/Floor.tnav"}
  ]
}
```

从工程所在目录运行下面的命令。第一条会更新过期产物并导出可离线打开的引用图。第二条可以查到源文件影响了哪些产物和关卡。第三条只检查。最后一条会在打包前自动执行同一批规则。

```sh
tenon assets Garden --rebuild --strict -o Garden.html
tenon assets Garden --why sources/Rock.glb
tenon check Garden
tenon package Garden --target all -o Release
```

也可以从[工作台](studio.md)点「更新资源」，再打开「资源引用 → 导入」。引用图会标明工具、参数、状态、来源和使用位置。只打开引用图或执行 `tenon assets` 不会改动资产。工作台已打开的场景需刷新预览才能看到新内容。

## 支持的导入器

| 工具 | 来源与产物 | 选项 |
| --- | --- | --- |
| [mipmap](mip-streaming.md) | PNG、JPEG → TVT | `space` 默认 `srgb`，数值、法线等数据贴图使用 `linear`。`"tiles": true` 选择 TVT2 分块 |
| [meshpack](scenes.md) | 单文件 GLB → 压缩 GLB | `extension` 默认 `khr`，也可选择 `ext` |
| [cluster](virtual-mesh.md) | 静态 glTF、GLB → TVG | `part` 选取从 0 开始的网格编号 |
| [navmesh](navigation.md) | 静态 glTF、GLB → TNAV | `part` 指向专用行走面，`space` 可选 `xz` 或保留楼层高度的 `xyz` |

- 最多 1024 条规则。使用相对于工程根目录的路径、正斜杠和小写扩展名。每个产物位于 `assets/` 下，且只能有一个生成规则。禁止符号链接、越界路径、循环依赖和自定义 shell 命令。多部件模型先用 `tenon cluster MODEL.glb --list` 查看编号。
- 规则可以任意排列。产物作为其他规则的来源时自动先生成。外置缓冲和贴图需和 glTF 放在同一资源根目录下，保留相对路径。glTF 内部 URI 只指向原始素材。中间生成的压缩 GLB 也在 `assets/` 中，会随客户端一起分发。
- 生成后由游戏引用目标文件。若希望按块传输，仍要在 `tenon.stream` 中列出 TVT、TVG 或区域清单。[区域清单](regions.md)不追踪仅用于制作游戏的导入依赖。

## 更新与失败恢复

完整 SDK 在 `build`、`run`、`package` 和视频导出前更新资产。`check` 和轻量 SDK 仅验证，发现过期产物就停止。没有 `tenon.imports` 的工程沿用原流程。

- 记录保存在 `tenon.imports.lock`，包含 SDK 版本、工具、参数和来源内容合成的指纹，以及每个产物的 SHA-256。修改时间不参与判断。输入内容相同的规则会跳过，重新生成的文件若字节不变也不替换。原文件、导入规则、记录和需要在轻量 SDK 上直接使用的产物应随工程一同保存。
- 第一次导入发现同名文件时，只有生成结果完全相同才接管。若有人手动修改已有产物，则停止并保留文件。先把需要保留的修改移回素材源或备份到其他目录。移走有冲突的产物后可以重新导入。删除一条规则不会删除磁盘文件。
- 同一工程的导入任务串行执行。在工程内临时目录生成全部待更新文件，提交前再次核对输入、规则、产物和旧记录。转换失败不会更换旧文件。替换中发生普通写入错误时，通过原文件的硬链接恢复已提交项。工程目录和产物需位于同一支持硬链接的文件系统。多文件提交不保证在系统掉电或进程被强制杀死时原子完成，恢复后应执行检查。
