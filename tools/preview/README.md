# 试玩页的自适应封面

发布步骤见[在线试玩与发布](../../guides/preview.md)。给 `stage.py` 增加 `--cover-encoder /path/to/ffmpeg`，可用带 `libwebp` 的 FFmpeg 为十三款游戏生成 WebP 封面。编码失败会停止本次暂存。省略参数则直接使用 PNG。

原图和 ZIP 中的离线页面保持可用。在线页面通过 `picture` 按布局和屏幕像素密度选择文件，保留 PNG 作为后备。封面只缩小到不超过原宽的 512 或 960 像素，另保留原尺寸的 WebP。每个文件按编码后的 SHA-256 命名。部署时请包含 [routes.conf](routes.conf) 中的 `/covers/` 配置，返回 `image/webp` 和长期缓存响应头。

## 核对

```sh
TENON_FFMPEG=/path/to/ffmpeg python3 -B tools/preview/check_portal.py
python3 -B tools/preview/verify.py build/preview "$SITE"
node tests/portable/portal_covers.mjs "$SITE"
```

浏览器检查在三个独立配置中强制加载所有封面，输出图片响应体的字节数，并确认没有同时请求后备 PNG。传入第二个参数可将截图与逐张记录写入已有目录。站点使用 `https://` 或仅供本机验证的 `http://127.0.0.1`。
