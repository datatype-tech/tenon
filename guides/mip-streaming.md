# 按需加载贴图层级

近景需要清晰的贴图，远景和反射通常可以使用较小的版本。Tenon 可以把 PNG 或 JPEG 烘成一条 TVT1 贴图链。每层保留 RGBA8 像素，分别无损压缩。最长边不超过 64 像素的层级始终驻留，画面第一次出现时就有可用的颜色和透明度。

## 为关卡制作贴图

在工程目录外执行烘焙，把输出放在工程的 `assets/` 中。工具会拒绝覆盖已有文件。确认新版本后再替换工程内的旧文件。

```sh
tenon mipmap Art/Facade.png -o Garden/assets/Facade.tvt
tenon mipmap Art/StoneNormal.jpg --space linear -o Garden/assets/StoneNormal.tvt
```

- 反照率、发光颜色选择默认的 `srgb`。引擎先在线性空间过滤颜色，再编码回 sRGB。
- 法线、金属度和粗糙度、环境遮蔽选择 `linear`。Alpha 分量始终按线性数值过滤。
- 源文件最多 256 MiB，单边最多 8192 像素，完整链最多 33,554,432 个像素。奇数边长的下一级向上取整，最后一行或一列重复采样。

```text
level Gallery {
    entity Camera { type=camera; pos=0,0,3; target=0,0,0; }
    entity Wall {
        type=box;
        size=3,2,0.2;
        color=1,1,1;
        albedo_map="Facade.tvt";
        normal_map="StoneNormal.tvt";
        mip_kib=32768;
        mip_blocks=4;
    }
}
```

| 材质字段 | 默认 | 意义 |
| --- | --- | --- |
| `mip_kib` | 65536 | 场景内所有 TVT 已解码像素共用的硬预算，1 至 131072 KiB |
| `mip_blocks` | 4 | 每次提交视图最多读取或请求 1 至 256 块，每块最多 64 KiB |
| `mip_pixels` | 自动 | 此材质的目标最长边，0 只留常驻层，1 至 8192 请求相应精度 |

在含 TVT 的材质上设置。多个材质的共享预算必须一致。加载时先保留每个文件的常驻层，预算不足会报错。同一路径在多处引用只占一份。TVT 反照率的透明度来自自身的 Alpha 通道，支持 `alpha=mask` 和 `alpha=blend`，额外的 `opacity_map` 要求使用普通图片。嵌在 glTF 中的贴图仍然随模型导入。

## 从游戏脚本控制

```bid
// 在 begin 中绑定到已有材质。0 表示反照率。
const path=import("tenon.engine.assets.library").project()+"/Facade.tvt";
if (!scene.map(wall,0,path)) return false;
if (!scene.textures.configure(32768,4)) return false;
// 拍摄特写时优先请求 2048，结束特写时传 -1 恢复自动选择。
if (!scene.textures.request(wall,2048)) return false;
```

`request` 持续有效，下一次渲染才会开始读取。自动选择会使用相机视锥、投影大小和世界变换。分页模型使用根页包围球，盒子额外沿视线投影半轴，其他几何以原点附近的单位模型估算。超大地表、重复 UV 或偏心模型可以手动指定需求。共享贴图采用最大的需求。细节选择会为已加载层保留 12.5% 的余量，减小距离临界点附近的反复加载。

## 虚拟贴图瓦片

要给单张大图的局部特写保留细节，可以单独烘成 TVT2。原来的 TVT1 和普通图片仍可共用一个图集。

```sh
tenon mipmap Art/Panel.png --tiles -o Garden/assets/Panel.tvt
```

在含 `.tvt` 的材质上使用 `mip_focus=0.15,0.20,0.05;`。三个值依次为 UV 中心的 U、V 和正方形半径，都在 0 到 1 之间。半径 1 覆盖整张。搭配 `mip_pixels` 可指定目标层级。坐标表示纹理空间，重复铺贴时屏幕中心可能正好在 UV 接缝。游戏也可以每帧移动焦点。

```bid
if (!scene.textures.request(wall,2048)) return false;
if (!scene.textures.focus(wall,0.15,0.2,0.05)) return false;
```

- 最长边超过 64 的层按行切成 64 × 64 瓦片，右侧与底部保留实际尺寸。每个瓦片单独压缩与校验。所有更小的层常驻。每个高清瓦片在设备页表占 4 字节，最多 262144 个表项共享同一场景预算。
- 焦点窗口会覆盖双线性采样的相邻纹素，多个引用合并需求。缺少细节时先选已加载的父层，再计算该层的滤波坐标。法线、颜色和透明裁切遵循同一个寻址规则。当前页表使用普通存储缓冲区，不依赖硬件稀疏绑定。
- TVT2 的每个瓦片用一次读块机会。一个延迟或损坏的块不会阻塞同图的其他瓦片。读取校验失败的块在本次加载中停用，贴图尾部或索引损坏时拒绝整张图。在焦点外仍可能看到较低清晰度，跨层边界可能出现清晰度变化。
- 例子中的 257 × 131 测试图完整 TVT1 常驻 180436 字节。在相同精度目标下，左侧窗口加载 TVT2 的 23 个高清瓦片中的 3 个，连同页表共 44440 字节。把需求调为 0 后保留 3224 字节。小贴图或整张同等精度的场景使用 TVT1 可省掉页表与额外请求。

## 单独交付高清层

工程根的 `tenon.stream` 每行写一个 TVT 路径。它可以同时包含[虚拟网格](virtual-mesh.md)和[场景区域表](regions.md)。

```text
assets/Facade.tvt
assets/StoneNormal.tvt
world assets/River.tnw
```

只有工程也提供了对应的区域表才写最后一行。未列入的 TVT 随游戏完整内嵌，仍按需要解码。列入的 TVT 仅内嵌目录、低清层和块索引，高清层作为 `pages/*.tpg` 交付。网页从同源读取，Windows 和 Linux 的轻量客户端从游戏目录读取，单文件 HTML 把块封装在文件中。完整 Linux 引擎直接按偏移读取原始 TVT。

当某个请求延迟时，其他贴图仍可加载。浏览器暂时取不到块时会退避重试。数据校验失败时继续显示上一个有效层级，当前场景不再请求该损坏层。修复文件后重新加载场景。

## 检查预算与画质

`tenon frames` 和 Studio 的「贴图流送」卡片可查看逐帧记录。脚本可用 `scene.textures.level(material,slot)` 查看驻留的最高精度，0 为原始分辨率，-1 为未绑定。用 `scene.textures.metric(key)` 读取下列计数。

| 编号 | 值 |
| --- | --- |
| 0、1、2 | 已驻留像素字节、有效预算字节、累计读取的高清层压缩字节 |
| 3、4、5、6 | 累计升级级数、累计回收级数、等待细化的贴图数、本次已用读块次数 |
| 7、8、9 | 独立贴图数、累计失败次数、当前受预算限制的贴图数 |
| 10、11 | 常驻层与页表字节、正在拼接的已读压缩字节 |
| 12、13、14、15 | 页表字节数、驻留瓦片数、等待瓦片数、因预算未选的瓦片数 |

TVT2 会把页表计入 0 号计数。升级与回收按瓦片累计，`level` 返回存在细节的最精细层。原生与浏览器轨迹使用 `mips.tableBytes`、`tiles`、`tilePending`、`tileLimited`。可以运行 `tenon frames TRACE.json --metric tileCount -o Report.html` 查看时间曲线。

拍摄离线静帧时，先让场景渲染到等待数为 0，同时检查受限数和失败次数。区域切换时整张常规图片仍会同步解码。TVT 的预算单独限制已解码层，还要预留临时压缩数据、普通贴图、连续图集、后端副本和更新时的峰值。TVT1 按整层调度。TVT2 按瓦片调度，图集整理和大量瓦片在同一帧上传仍可能出现耗时尖峰。

## 传输与回收

图集保持紧凑。每次调整分辨率时记录常规贴图和已有低清层在新旧图集中的字节区间。WebGPU、桌面 Vulkan Compute 和完整 Vulkan 光追后端都可以复用它们。

- 缓冲区无需变化时跳过原位置未变化的区间。数据偏移改变时从主机影子副本写入，避免在同一个缓冲区内做重叠复制。
- 需要改变缓冲区大小时，设备从旧缓冲区复制仍需保留的像素，只从主机上传缺失区间。旧版不匹配或新旧有效数据合计超过 128 MiB 时回到整张上传。使用设备复制时需要短暂同时容纳两份缓冲区。流送贴图回收超过 4 KiB 就可释放多余的缓冲空间，常规贴图沿用短期缓存。
- 轻量版和网页导出的帧记录包含 `buffers.textureWritten`、`buffers.textureCopied`，分别以字节统计本帧主机写入和设备内复制。均为 0 可以表示全部数据原地复用。完整客户端 `--inspect` 记录同名计数。`tenon frames` 的「内存与传输」卡片展示每帧读数。未统计驱动程序内部复制和硬件总线流量。
- 例如测试中一个 1024 × 1024 RGBA 贴图从 512 升到原始分辨率时，主机只上传 4 MiB 新像素，设备复制 1,398,100 字节的剩余层。降回 64 时仅在设备内复制 21,844 字节。可分别运行 [Vulkan](../tests/bid/tex_transfer.bid) 与 [WebGPU](../tests/portable/stream.mjs) 回归。

[瓦片测试](../tests/cli/tex_tiles.py)逐像素比较焦点内的原图和分块结果。[跨端测试](../tests/portable/tex_tiles.py)检查焦点移动、单块缺失、全断网与离线包。

[原生测试](../tests/cli/mipstream.py)比较静态贴图和流送结果，包含颜色空间、透明度、损坏和预算竞争。[客户端测试](../tests/portable/mips.py)包含转身回收、跨端迁移、HTTP 404、局部缺块和离线运行。
