# 在线试玩与发布

[Tenon 试玩页](https://code.simalth.me:8080/)在浏览器中运行 WebAssembly。支持 WebGPU 与 CPU 光追，画质、语言和输入设置保存在本机。菜单中的[网页编辑器](https://code.simalth.me:8080/editor/)可以直接打开示例，编辑后下载工程。

点首页各款游戏旁的「离线下载」，解压 ZIP，再用桌面浏览器打开唯一的 HTML 文件。文件中包含游戏、资源和许可说明，不需要安装引擎。离线版使用单线程 WebAssembly，可用的图形后端取决于浏览器。浏览器对本地文件的存档策略可能与在线模式不同。

点「下载全部 13 款游戏」可取得[完整离线合集](https://code.simalth.me:8080/downloads/Tenon-Arcade-Offline.zip)和[校验值](https://code.simalth.me:8080/downloads/Tenon-Arcade-Offline.zip.sha256)。解压后双击 `Tenon-Arcade/index.html`。选择 EN 可切到英文。请保留 `assets` 与 `games` 两个子目录，每款游戏只存一份。

在线试玩时，每款游戏都可以直接进入对应的编辑工程。点「编辑」后第一次会在当前浏览器中创建副本，重复进入会保留已保存的修改。点项目名进入[项目库](ide.md#从桌面进入本地项目)还可以新建独立副本、切换中英文、导入文件夹和 ZIP。要在另一台设备上继续，请下载工程 ZIP。联机、修改玩法脚本和打包需要本机 SDK。

| 入口 | 目标 | 键盘 |
| --- | --- | --- |
| [子午庭](https://code.simalth.me:8080/play/) | 让三颗金珠依次对准光环 | A/D 环绕，W/S 升降，空格确认 |
| [烬渡](https://code.simalth.me:8080/play/crossing/) | 收齐六枚信标并突破守卫 | A/D 移动，空格跳，J 射击，K 冲刺，L 防御 |
| [逐潮](https://code.simalth.me:8080/play/voyage/) | 依次穿过五个航标 | A/D 转向，空格加速，J 制动，L 领航 |
| [对影](https://code.simalth.me:8080/play/counterform/) | [转动两座雕像](counterform.md)，完成三组姿态 | A/D 左盘，W/S 右盘，空格确认 |
| [环跃](https://code.simalth.me:8080/play/relay/) | [贴地穿过青环，跃起穿过金环](relay.md) | A/D 换道，W/S 变速，空格跳跃 |
| [夜港灯笼](https://code.simalth.me:8080/play/lantern/) | [按顺序点亮七盏灯，设计自己的路线](#夜港灯笼) | A/D 移动，空格跳跃，P 暂停，R 重开 |
| [熔核](https://code.simalth.me:8080/play/flux/) | [避开光束，用护盾冲击击退三波无人机](flux.md) | A/D 移动，按住 J 开火，空格释放护盾冲击 |
| [信标庭院](https://code.simalth.me:8080/play/duet/) | 选择一个圆环，与电脑搭档一起点亮灯台 | WASD 移动，空格点灯，K 标记 |
| [林廊](https://code.simalth.me:8080/play/cloister/) | 走完五个区域，抵达暮门 | W/S 前后，A/D 环顾，空格自动前行 |
| [灯塔漫游](https://code.simalth.me:8080/play/beacon/) | 探索灯塔岛，沿八个路点漫游 | WASD 移动，空格跳，回车自动寻路 |
| [排练场](https://code.simalth.me:8080/play/motion/) | 观察角色动作过渡与物理倒地 | A 行走，D 奔跑，空格跳，J 敬礼，K 倒地或起身，L 切换[动作匹配](matching.md) |
| [余晖](https://code.simalth.me:8080/play/optics/) | 观察玻璃的透射、反射与焦点 | A/D 环绕，W/S 升降，空格特写 |
| [交互展厅](https://code.simalth.me:8080/play/showcase/) | 切换九个场景与天气 | A/D 换景，K 天气，F2 搜索 |

信标庭院的静态页面使用 `duet` 模板，电脑搭档会主动前往另一侧。要在多台设备上玩，使用 [`coop` 和房间服务](networking.md)。[渲染画廊](https://code.simalth.me:8080/gallery.html)保留原有影片和原图。

## 夜港灯笼

[试玩示例](https://code.simalth.me:8080/play/lantern/)或下载[工程 ZIP](https://code.simalth.me:8080/downloads/Tenon-NightQuay-Project.zip)与[校验值](https://code.simalth.me:8080/downloads/Tenon-NightQuay-Project.zip.sha256)。按 A、D 移动灯笼，按空格跳到青绿色光圈处。依次点亮七灯后结算用时。按 P 暂停，按 R 重开。手机横屏可用左右键与跳跃键。首次移动或起跳才开始计时。

[打开路线编辑器](https://code.simalth.me:8080/editor/?template=lantern)，或者用 `tenon init NightQuay --template lantern` 新建工程。首次打开会显示 `assets/tenon.lantern.json`。先在上排选第几盏灯，再点下方目标灯位，交换两盏灯。用「提前」或「延后」移动一步，用「地面」或「需要跳跃」切换高度。点击「试玩」测试，按 Ctrl+Z 撤销，一键「还原路线」可恢复原始设置。

`route` 按点灯顺序列出从左到右编号 1 至 7 的灯位，每个位置只出现一次。`jumps` 的第一个布尔值作用于第一盏目标灯，后面依此类推。默认路线的成绩沿用 `night-quay.json`。自定路线按顺序和高度分别存档。可[下载单款离线版](https://code.simalth.me:8080/downloads/Tenon-NightQuay-Offline.zip)。

下载后把工程 ZIP 拖入 Tenon Projects，确认工程名称后打开。也可解压后在目录内执行 `tenon build . --target web --release`。把 `route.bid` 的 `lift` 从 `5.0` 改成 `5.5`，重新构建并感受跳跃高度的变化。在 `game.bid` 的 `lantern` 标记处打断点，可查看位置、速度和已点亮的灯数。

离线合集、安装助手和网页共用 13 款游戏的清单。运行 `tools/setup/release.py --web` 会使用同一个《夜港灯笼》工程构建各端，并在 `lesson/` 目录内输出工程归档和校验值。暂存网站时会逐文件比对 `templates/lantern/`，改过源码后请重新生成网页和 ZIP。

## 准备静态目录

先按[安装助手](setup.md)中的流程生成 `build/desktop-dist`。准备 `tools/preview/media.sha256` 列出的 33 个原始媒体文件。使用[安装包验收脚本](setup.md#验收成品)获得 `setup-zh.png`、`setup-en.png`、`Tenon-Projects.png` 和 `Tenon-Projects-English.png`。把 `--shots` 指向截图目录。该测试会在空白的临时位置安装并运行组件。

```sh
python3 -B tools/preview/stage.py --media media --inputs build/desktop-dist \
  --packages build/desktop-dist/packages --shots shots --output build/preview
python3 -B tools/preview/check.py build/preview
```

脚本在合并站点资源之前，用同一款游戏的独立程序和本地数据构建 `downloads/Tenon-名称-Offline.zip`。同名文件加 `.sha256` 可核对下载内容。网页按钮按压缩包的实际大小显示 MiB。离线包与在线工程共用脚本和内容，编辑时从「编辑」进入并导出工程 ZIP。

在已有暂存目录中，可以单独运行 `python3 -B tools/preview/library.py Site -o Tenon-Arcade-Offline.zip` 生成合集。脚本会校验每款游戏，再逐字节核对合集内容。使用 `python3 -B tools/preview/check_offline.py Site/downloads --play` 会关闭浏览器网络，在两种语言下各从合集运行一个游戏，并逐个运行单款下载版。

发布多个游戏时，可用 `npm ci --ignore-scripts --prefix tools/editor` 安装仓库锁定的构建工具。在上述暂存命令中增加 `--esbuild tools/editor/node_modules/.bin/esbuild`，即可把共享播放器脚本和样式分别打包。省略此项时保留原模块入口。可执行 `TENON_ESBUILD=tools/editor/node_modules/.bin/esbuild python3 -B tools/preview/check_bundles.py` 验证根目录和子目录复用同一份播放器。

启用 `--esbuild` 后，网页编辑器将启动脚本合并到一个模块，保留旧模块路径和共享编辑状态。启动时加载工程索引、可编辑文件和首张场景快照。原始大贴图和模型数据按内容摘要存入 `/editor/resources/`，完整渲染、试玩或导出会先补齐并校验。浏览器本地工程继续从自己的存储读取。

暂存时可以设置 `TENON_FFMPEG` 指向 FFmpeg 以生成缩略图。内含 libwebp 时会尝试压缩首张快照，只有解码后像素完全一致且体积更小时才使用 WebP。下载当前渲染图仍可获得原始 PNG。

暂存时会校验[可复用资源](web-workers.md#复用网页资源)的长度和摘要。相同块只在 `/play/bundles/` 中存一份，流送几何体留在游戏目录。内容寻址的块、脚本和样式可在浏览器缓存一年。入口 HTML 和游戏 Wasm 仍需重新验证。Wasm、资源块和共享播放器的预压缩文件在节省至少 3% 时保留。Nginx 需启用 `http_gzip_static_module`，让支持 gzip 的浏览器收到压缩内容。校验脚本会分别比对压缩响应和未压缩响应。

安装页使用验收时生成的中英文原图。安装程序和项目工作区为固定视图。若同时提供 `setup-win-zh.png` 与 `setup-win-en.png`，安装页会分开显示 Linux 和 Windows 预览。目录选择使用 `setup-custom.png` 与 `setup-custom-en.png`。游戏库使用 `library-linux-zh.png` 与 `library-linux-en.png`。用方向键可切换预览，点击图片打开原图。发布前请确认截图中只有测试目录，未包含个人路径。

`stage.py` 需要 Node.js 和新的输出目录。它检查安装包和流送分块，复制允许的资源，并通过 V8 逐个编译编辑器、单线程和多线程 Wasm 模块。任一模块无法编译都会中止暂存。命令只写本地文件。部署时使用 HTTPS，设置正确的 Wasm MIME 类型，在服务器块里引用 `tools/preview/routes.conf` 的路径规则。它包含播放器、编辑器需要的跨源隔离和内容策略。站点根目录只指向生成的 `build/preview`。保留上一份目录作为回退版本。

## 验收

```sh
python3 -B tools/preview/verify.py build/preview "$SITE"
python3 -B tools/preview/check_offline.py build/preview/downloads --play
node tests/portable/portal.mjs "$SITE" build/portal-shots
node tests/portable/web_cache.mjs "$SITE"
python3 -B tools/preview/check_lesson.py
node tests/portable/lantern.mjs "${SITE%/}/play/lantern/"
node tests/portable/ide_load.mjs "${SITE%/}/editor/?lang=en"
node tests/portable/ide_pages.mjs "${SITE%/}/editor/"
TENON_TEST_RENDERER=software node tests/portable/gallery.mjs "$SITE"
TENON_TEST_RENDERER=gpu node tests/portable/gallery.mjs "$SITE"
```

`check_offline.py` 默认检查所有单款游戏的 ZIP 和摘要。加 `--play` 会逐个解压到临时目录，禁用 Chromium 网络后运行完整演示。可以用 `--game meridian` 指定单个游戏。

`ide_pages.mjs` 用于带 `--esbuild` 的站点，在单个测试页面中模拟损坏数据，验证重试和导出内容。`ide_load.mjs` 记录首次可操作、场景图就绪和传输量。在同一台 Linux 主机上使用 Chrome，模拟 5 MB/s 和 45 ms 延迟，对同一份子午庭工程交替冷启动三次，得到以下中位数。实际时长会随网络和机器负载变化。

| 网页编辑器 | 首图前资源请求 | 传输字节 | 界面就绪 | 首张场景图 |
| --- | ---: | ---: | ---: | ---: |
| 原始模块与完整 ZIP | 331 | 17,704,349 | 9.75 秒 | 12.80 秒 |
| 合并模块、缩略图和按需资源 | 8 | 3,309,809 | 1.54 秒 | 3.10 秒 |

`web_cache.mjs` 在全新浏览器中依次打开子午庭、信标庭院，再返回子午庭，记录首帧、请求数和传输字节数。还会在测试页内修改收到的一份数据，确认首帧前停止且有重试入口。提供第二个参数作为旧版站点地址时，两版各跑三次，交换先后顺序。浏览器限速为 40 Mbps、延迟为 45 毫秒，统计不含入口 HTML。

`SITE` 是本机回环地址或发布站点的完整 HTTPS 根地址。首项下载全部公开文件并比对 SHA-256、响应头和类型，包含两个完整安装包和十三款游戏的离线包。浏览器用例依赖 Chrome 和 Node.js。GPU 测试使用 SwiftShader 进行 WebGPU 功能验收，独立显卡实测需另做。
