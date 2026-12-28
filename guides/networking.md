# 让多台设备加入同一局

`tenon init --template coop` 创建《信标庭院》。两个玩家分别进入左右圆环，按空格、手柄下方的确认键或触屏菱形键开关信标。金色灯是自己，青色灯是队友。两边同时亮起时显示“双信标已同步”。调试时可给其中一个客户端加 `--demo` 让它自动驶向一侧。

## 本地运行

先创建项目并构建客户端。

```sh
tenon init Yard --template coop
tenon build Yard --target linux-live --release
tenon build Yard --target web --release
tenon build Yard --target windows --release
```

在三个终端分别运行下列命令，保持前两个终端开启。

```sh
tenon room --origin http://127.0.0.1:8000
tenon run Yard --target web --release -- --port 8000
./Yard/build/linux-live/game --demo
```

打开 `http://127.0.0.1:8000/`，用 WASD 或方向键移动。Windows 客户端位于 `Yard/build/windows/game.exe`。网页用实际访问地址匹配允许的来源，主机名、协议和端口都须一致。若换用 localhost，需要另加 `--origin http://localhost:8000`。不允许本地文件产生的空来源。

默认服务只监听本机的 `127.0.0.1:27810`。同一局域网内测试时，将 `Yard/game.bid` 顶部的 `endpoint` 改为测试机地址，重新构建，并给 `tenon room` 指定测试机内网地址 `--listen` 和对应端口 `--port`。HTTPS 网页应使用 HTTPS 服务地址。内置开发服务只提供 HTTP，适合受控测试环境。它没有账号、匹配、封禁、持久化或公网访问控制。不要直接开放到公网。

## 在自己的游戏中复用

```bid
private var room=import("tenon.engine.networking.room").Room();
// begin
room.connect("http://127.0.0.1:27810/room","yard");
// step，每个固定模拟步调用一次
room.update(1.0/60.0,command.move,-command.aim,command.fire ? 1 : 0);
// draw
for (i in 0..room.count()) {
    const key=room.id(i);
    const pos=room.position(key);
    const is_me=key==room.local();
}
```

- 房间名为 1–32 个英文字母、数字、下划线或连字符。服务容纳 32 个房间，每房最多 8 名玩家。玩家 ID 在同一服务进程内不复用。用 ID 关联角色，列表下标随退房改变。
- 状态依次为 `joining`、`playing`。调用 `leave()` 后处于 `leaving`，继续 `update` 直到 `closed`。直接 `close()` 立即释放本地句柄，服务器会按超时回收角色。断线后检查 `error`，在 `error` 状态可以调用 `connect` 重试。加入请求不会自动重送，避免重复分配角色。
- 坐标为米。显示位置用 `position(id)` 在两个快照之间插值，规则判定用 `target(id)` 读取服务器已确认位置。`buttons(id)` 为 16 位按键，`acknowledged()` 为本地已确认的输入序号。示例按键可切换或持续按下，两个圆环由各端按同一份快照判断。
- 输入轴范围为 −1 至 1，按模拟时间最多每秒发 20 次。每条连接最多一笔请求在途。积压时只发送最新输入，瞬间的按键边沿要由游戏保持到确认。传输失败或超时连续重试两次，计入 `retries`。`latency` 为请求等待的模拟秒数，离线快进时与真实时延有差别。
- 服务按单调时钟以 30 Hz 积分移动，速度上限约 4.2 米/秒，活动范围为两个轴各 ±12 米。只接收输入，忽略旧序号，最近输入保留 9 步，失联 300 步回收席位。游戏录像只保存本地输入，重放联机时还需单独保存服务端快照。

## 按实时节奏测试联机

桌面轻量客户端可用 `--headless --realtime` 驱动没有窗口的联机玩家。引擎用单调时钟按每秒 60 步运行，等待期间让出 CPU。`--stride` 只控制渲染间隔，最后不足一个间隔也会绘制。发生长时间停顿后会重新对齐时钟，避免集中补发陈旧输入。调试轨迹的每帧耗时包含等待时间，测渲染吞吐时请去掉 `--realtime`。

先启动房间服务。启动两个独立的客户端，分别指定截图名。以下例子跑 120 个逻辑步，在第 120 步绘制一次。用 `--watch yard` 可以记录每个检查点。

```sh
./game --headless --realtime --demo --no-audio --ticks 120 --stride 120 --capture last.png
```

## 传输与协议

`tenon.engine.networking.channel.Channel` 可单独对接自有 HTTP(S) 服务。每个游戏最多 8 个端点。`open(url,ms)` 接受 100–30000 毫秒，`post(text)` 接受 1–8192 字节的 UTF-8 文本。响应上限 32768 字节，不接受内嵌 NUL。用 `poll()` 读取非阻塞状态和 `reply`。0 为传输中，1 为空闲，100–599 表示 HTTP 状态，−1 至 −5 依次为传输失败、超时、超长、非法文本、已关闭。每次成功提交都会清空旧响应。

Linux 使用 libcurl，Windows 使用 WinHTTP，Web 使用浏览器 fetch。桌面网络线程不会回调 Bid，浏览器请求不会保留 Wasm 内存视图。连接不跟随重定向，不携带浏览器凭据。Linux 完整运行时和启用此模块的 Linux 轻量客户端依赖系统 `libcurl.so.4`。

开发房间接收 `POST /room`，正文为 UTF-8 JSON，类型为 `text/plain`。首条请求使用 `{"v":1,"room":"yard","op":"join"}`。回复含仅分配给本人的 `lease`，随后输入请求带此字段、`"op":"input"`、递增的 `seq`、整数轴 `x` 和 `z`（−1000 到 1000）以及 `buttons`。退出用 `"op":"leave"`。快照含 `v`、`tick`、`rate`、`you` 和 `players`，每行为 `[id,ack,x毫米,z毫米,buttons]`。错误码 409 表示满员，410 表示席位失效，503 表示房间数已达上限。

调试跨端联机时，可在桌面加 `--watch 'yard:linked==1'`，在浏览器地址加 `?watch=yard%3Alinked%3D%3D1`。检查点会给出在线人数、服务器时钟、输入确认序号、联机错误码和目标状态。多人测试宜采用实时模式。固定帧导出按模拟步推进，速度受渲染负载影响，房间服务仍按真实时钟更新。

可运行 `ctest --test-dir build --output-on-failure -R 'network.coop|portable.network'`。后者需在 CMake 配置时加 `-DTENON_PORTABLE_TESTS=ON`。
