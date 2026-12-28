"""Prepare scene movies from saved timeline assets, without compiling game scripts."""


def sequence(root, data, preset):
    from ide.files import locate
    settings = {**preset, "width": (*preset["width"], 2560, 3840), "shutter": (0, 90, 180, 270, 360),
                "spp": (1, 2, 4, 8, 16, 32, 64, 128, 256), "bounces": (1, 2, 3, 4, 6, 8),
                "language": ("en", "zh"), "audio": (True, False)}
    if not root or set(data) != {*settings, "target", "timeline", "scene", "frames", "start"}:
        raise ValueError("请提供完整的时间轴导出设置")
    for key, choices in settings.items():
        if type(data[key]) is not type(choices[0]) or data[key] not in choices:
            raise ValueError("无效的影片设置 " + key)
    frames, start = data["frames"], data["start"]
    if type(frames) is not int or not 1 <= frames <= 36000:
        raise ValueError("请导出 1 至 36000 帧")
    if type(start) not in (float, int) or not 0 <= start < 86400:
        raise ValueError("无效的导出起点")

    def asset(key, suffix):
        file = locate(root, data[key])
        if file.suffix != suffix or not file.is_relative_to(root / "assets"):
            raise ValueError("请在 assets 内选择 " + suffix)
        return file

    width = data["width"]
    args = ["--scene", asset("scene", ".tnm"), "--timeline", asset("timeline", ".json"),
            "--time", str(start), "--once", "--width", str(width), "--height", str(width * 9 // 16),
            "--fps", str(data["fps"]), "--frames", str(frames), "--headless", "--tone", "filmic",
            "--lang", data["language"], "--backend", data["backend"], "--quality", data["quality"]]
    if data["quality"] == "photo":
        args += ["--spp", str(data["spp"]), "--bounces", str(data["bounces"])]
    if data["shutter"]:
        args += ["--shutter", str(data["shutter"])]
    if not data["hud"]:
        args.append("--no-hud")
    if not data["audio"]:
        args.append("--no-audio")
    return args
