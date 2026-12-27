# 项目网页与字体

没有额外文件时，`tenon build 项目 --target web` 使用[内置页面](../portable/web/index.html)。在项目的 `main.bid` 旁边添加以下任意文件，就能定制网页。完整例子在 [templates/web](../templates/web)，也会安装到 SDK 的 `share/tenon/templates/web`。

| 文件 | 用途 |
| --- | --- |
| `tenon.web.html` | 整个页面的 HTML 骨架 |
| `tenon.web.css` | 在内置样式之后加载的样式 |
| `tenon.web.js` | 游戏启动前加载的自包含 ES 模块，可监听 `tenon-ready` |

## 自定义页面

在 head 和 body 内各保留一次对应的插槽。构建器插入当前 SDK 的启动文件、游戏画布、进度条、输入控件和调试面板。更新引擎时无需复制播放器内部结构。模板中的额外元素请使用自己的 ID。

```html
<!doctype html>
<html lang="zh-CN">
<head>
  {{TENON_HEAD}}
  <title>{{TENON_TITLE}} · 日晷工作室</title>
</head>
<body>
  <div class="stage">
    <p data-tenon-name></p>
    {{TENON_PLAYER}}
  </div>
</body>
</html>
```

`{{TENON_TITLE}}` 用于页面标题。任何带 `data-tenon-name` 的元素都会在启动时填入游戏名。显示名称以文本方式插入。可以只用 CSS 修改内置页面的颜色、字体、尺寸和布局。

```css
@font-face {
  font-family: Studio;
  src: url("{{TENON_ASSET:fonts/Heading.ttf}}") format("truetype");
}
:root { --accent: #efbf75; --brand-font: Studio }
.stage { display: grid; justify-items: center; width: 100% }
.stage p { font-family: Studio, sans-serif }
#tenon-player .viewport { border-radius: 6px }
```

将相应字体放在 `assets/fonts/Heading.ttf`。构建时会把 `{{TENON_ASSET:相对路径}}` 转为数据 URL，支持 TTF、OTF、WOFF、WOFF2 和 PNG、WebP、AVIF、JPEG、SVG。路径只能引用项目 `assets` 内的常规文件。游戏资源和网页样式会各自携带一份数据，建议用精简过的字体。发布时将素材说明和许可放到 `assets/CREDITS.txt`。

```js
document.addEventListener('tenon-ready', ({detail}) => {
    const {game, canvas} = detail;
    canvas.setAttribute('aria-label', game);
});
document.addEventListener('tenon-complete', ({detail}) => {
    const output = document.querySelector('.game-result');
    if (output) output.textContent = detail.result;
});
```

`tenon-ready` 表示项目名和画布已挂载。正常结束时，播放器先将 `canvas.dataset.state` 设为 `draining`，停止请求网格分块，等待最后一帧和计时结果。随后释放计算缓冲区和 Wasm 内存引用，保留最终画面、回放和可导出的调试记录。变为 `complete` 后触发一次 `tenon-complete`，可读取游戏名、画布和结果文本。可用 `?demo=1&ticks=840&stride=120` 快速验证《子午庭》。运行失败时状态为 `error`，不会触发完成事件。

脚本在玩家浏览器中运行。把其他依赖打包进同一个模块即可保留离线能力。页面和脚本由项目作者提供，使用前应确认来源。在线发布用 HTTPS，`game.wasm` 的 MIME 类型为 `application/wasm`。如果使用内容安全策略，需允许当前站点的脚本、样式、Wasm 和用到的数据 URL 类型。

```sh
tenon build Game --target web --release
tenon package Game --target web -o Release
tenon package Game --target web -o Game.html
```

第一个命令生成构建目录，第二个导出独立的站点目录，第三个生成可直接打开的单文件页面。修改自定义文件后重新执行构建即可。不要把自定义代码写入生成目录。

## 在游戏中载入字体

网页控件和游戏 HUD 独立绘制。游戏字体在 Bid 中声明，所有目标使用相同的项目资源路径。

```bid
var fonts=import("tenon.engine.ui.fonts").Fonts();
// 在 begin 中
if (!fonts.open_project("fonts/Heading.ttf","fonts/正文.ttf")) return false;
// 在 draw 中，调用 capture.display(frame,0) 后
const hud=import("tenon.engine.ui.canvas").Canvas(frame,capture.width,capture.height);
hud.text(fonts.latin,"MERIDIAN",18.0,22.0,10.0,0,0xffffff,255);
hud.text(fonts.han,"子午庭",18.0,38.0,10.0,0,0xffffff,255);
// 在 end 中
fonts.close();
```

`open_project` 两个参数分别是拉丁字体和中文字体，相对 `assets`。一侧留空即可沿用内置字体。使用显式 `tenon.assets` 清单时，列出仍需内置的 `game/fonts/DejaVuSans-Bold.ttf` 或 `game/fonts/DroidSansFallbackFull.ttf`。也可用 `open_files` 传入两个已解析的资源路径。加载失败返回 false 并保留上一对字体。

HUD 推荐使用静态 TTF 字体。完整版使用 FreeType 和 HarfBuzz，轻量播放器使用 stb_truetype，复杂文字排版与字距可能有差异。WOFF 和 WOFF2 用于网页 CSS。
