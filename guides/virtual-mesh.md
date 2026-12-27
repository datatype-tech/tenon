# 静态模型分页

Tenon 的 TVG1 文件把同一静态网格的多个精度层级组织成二叉树。渲染时，Bid 根据相机、实体变换和屏幕误差为每个实例选择细节。视野外的簇仍保留粗网格，镜面反射和阴影射线都可以命中。适合不同距离能看见的雕像、岩石、建筑等静态物件。

## 构建和检查

在仓库根目录执行以下命令。输出文件名需要尚未使用。

```sh
model=samples/meridian/assets/marble_bust_01/marble_bust_01.gltf
./build/bin/tenon cluster "$model" --list
./build/bin/tenon cluster "$model" --part 0 -o build/Marble.tvg
./build/bin/tenon render --scene build/Marble.tvg --width 640 --height 480 \
  --spp 4 --bounces 2 --backend cpu -o build/Marble.png
```

- 输入支持 glTF 2.0 的 `.glb` 和 `.gltf`。多部件文件需用 `--list` 查出序号，再用 `--part N` 为每个部件单独构建。仅有一个部件时可省略序号。有动画、蒙皮或形变的模型应沿用原来的动态网格流程。
- 文件储存局部坐标、法线、两组 UV 和索引。场景负责变换、材质、贴图和碰撞。直接查看 TVG 使用默认材质、双光源和自动构图，缓存为 32 MiB。
- 文件同时存储叶子和各级简化网格，因此磁盘体积可能增加。示例的 17,456 个三角形分为 263 个叶子，连同父节点共 525 页，文件约 2.04 MiB。根节点保留 2,196 个三角形。

## 在关卡中使用

将以下文本保存为 `build/Study.tnm`，与上述 `Marble.tvg` 同目录。

```text
level Study {
    entity Camera { type=camera; pos=0,0.25,0.87; target=0,0.22,0; fov=37; }
    entity Sun { type=sun; direction=-0.53,-0.83,-0.53; color=1.8,1.55,1.32; angle=3; }
    entity Statue {
        type=paged; src="Marble.tvg";
        color=0.72,0.6,0.52; metallic=0.08; roughness=0.3;
        cache_kib=4096; load_pages=8; error_px=0.75;
    }
}
```

```sh
./build/bin/tenon render --scene build/Study.tnm --window --backend auto
./build/bin/tenon render --scene build/Study.tnm --frames 48 --width 320 --height 180 \
  --spp 1 --bounces 0 --backend cpu -o build/study.png
```

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `cache_kib` | 8192 | 每份文件的解码缓存上限，取 1 至 524288 的整数，至少要容纳根页 |
| `load_pages` | 16 | 每次提交视图时，最多额外读入 1 至 65535 页。打开文件时单独读取目录和根页 |
| `error_px` | 0.75 | 目标投影误差为 0 至 64 像素，设为 0 会请求全部叶子。正数 `--detail-px` 可覆盖此值 |

[示例游戏](../tests/portable/paged.bid)也可以通过 `scene.geometry.pages.attach(scene.world,id,file,material,kib,rate,pixels)` 添加部件。将 TVG 放在工程的 `assets/` 下，用 `tenon.engine.assets.library.project()` 取得资产根目录。相同场景内对同一路径的实例共享缓存和读入预算，三个参数应保持一致。调用 `scene.release()` 会关闭缓存及文件。

## 了解实际开销

- 一次细化需要两个子页。只有一个可用时仍显示父级，下一帧继续。当前视图使用的页和祖先受保护，预算不足时优先淘汰最久未用的页。无法再细化时保留可用层级。相机静止时只要还有待处理请求就会继续加载。
- 完整 Linux 渲染器按文件偏移同步读取。Web、Windows 和 Linux 轻量版从内嵌资源中按页解码，下载时会取得整个编码文件。缓存上限只计算解码后的顶点和索引，另需给目录、编码资源、选中的世界空间三角形、光追加速结构和材质预留空间。此版本尚未提供网络分块请求或 GPU 显存调度。
- 单部件最多 524,288 个源三角形、65,535 个页。每进程可同时打开 64 份虚拟网格。实际可见三角形仍受目标渲染器的帧预算限制。
- 静帧或离线渲染需要确定的细节时，设置足够的 `cache_kib` 和 `load_pages=65535`。在示例中 `cache_kib=4096; error_px=0;` 可在首帧读完全部叶子，所有页解码后共 3,065,092 字节。
- F3 在窗口或浏览器中显示驻留页数。网页帧记录含 `pages.bytes`、`budget`、`readBytes`、`pending`、`limited` 与 `evicted`。命令行报告按文件列出相同信息。`pending` 表示等待后续加载的请求数，`limited` 表示当前视图受内存预算限制的请求数。
- [原生测试](../tests/cli/virtual.py)覆盖缓存回收、数据损坏、摄像机预览和三个后端。[导出测试](../tests/portable/paged.py)以每帧一页为限，验证相机转向、细化和网页调试记录。
