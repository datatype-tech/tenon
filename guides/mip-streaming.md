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
| 10、11 | 常驻层的像素字节、正在拼接的已读压缩字节 |

拍摄离线静帧时，先让场景渲染到等待数为 0，同时检查受限数和失败次数。区域切换时整张常规图片仍会同步解码。TVT 的预算单独限制已解码层，还要预留临时压缩数据、普通贴图、连续图集、后端副本和更新时的峰值。改变层级时会重新拼合并上传图集。当前调度单位是整层，大贴图升级帧可能有解码或上传耗时尖峰。

[原生测试](../tests/cli/mipstream.py)比较静态贴图和流送结果，包含颜色空间、透明度、损坏和预算竞争。[客户端测试](../tests/portable/mips.py)包含转身回收、跨端迁移、HTTP 404、局部缺块和离线运行。
