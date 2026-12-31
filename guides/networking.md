# 让多台设备加入同一局

`tenon init --template coop` 创建《信标庭院》。两个玩家分别进入左右圆环，按空格、手柄下方的确认键或触屏菱形键开关信标。金色灯是自己，青色灯是队友。两边同时亮起时显示“双信标已同步”。调试时可给其中一个客户端加 `--demo` 让它自动驶向一侧。

单人练习可以运行 `tenon init Practice --template duet`，再执行 `tenon run Practice`。搭档会等你选边并前往另一侧。中线附近有缓冲区，防止频繁换边。这个模板与 `coop` 共用场景、输入和机关，通过 `session.bid` 选择本地搭档，无需启动服务。[在网页中试玩](https://code.simalth.me:8080/play/duet/)。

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

默认服务只监听本机的 `127.0.0.1:27810`。同一局域网内测试时，将 `Yard/game.bid` 顶部的 `endpoint` 改为测试机地址，重新构建，并给 `tenon room` 指定测试机内网地址 `--listen` 和对应端口 `--port`。HTTPS 网页应使用 HTTPS 服务地址。内置开发服务只提供 HTTP，适合受控测试环境。它没有账号、段位匹配、封禁、永久世界存档或公网访问控制。不要直接开放到公网。

## 编辑器多人试玩

在 `tenon editor Yard` 的「运行」右侧展开菜单，选择「多人试玩…」。创建 2–4 个独立 Web 游戏实例，无需另开 `tenon room`。用《信标庭院》验证时选择「全部自动演示」。看两个角色走向各自的圆环，顶部应显示「双信标已同步」。

- 默认手动控制 1 号，其余客户端执行游戏的 `pilot()`。点击某个画面后向该游戏发送键盘输入。点击标题中的编号切换统计、暂停、单步、实体检查与脚本调试。其他客户端命中源码断点时会自动继续。服务器时钟继续推进，长暂停会触发断线。
- 「网络模拟」可以在运行中调整 0–800 毫秒往返延迟、0–200 毫秒抖动和 0–30% 输入丢包。服务端前后各等待一半模拟延迟，实际延迟还受浏览器调度和渲染速度影响。按客户端累计输入比例丢弃请求，连接和主动离开不计入这个比例。
- 单击无线电按钮模拟完全断线，再次单击恢复链路。连续三次输入失败后，游戏需要重新加入。《信标庭院》用空格或复位键重新加入。底部显示最近确认的输入序号、位置、得分、模拟延迟和丢弃次数 / 请求总数。
- 试玩只把游戏网络模块中路径为 `/room` 的请求送到本次本机服务。该模块的其他外发请求会失败。每端使用单个渲染工作线程，关闭音频和存档写入。停止时清空房间，模拟代码不会进入发布包。游戏的实际联网地址要另用导出的客户端验证。

与 [UE5 多人试玩](https://dev.epicgames.com/documentation/unreal-engine/testing-multiplayer-in-unreal-engine)和[网络模拟](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-network-emulation-in-unreal-engine)对照，这里模拟的是 Tenon 房间协议的请求，范围不含原始 UDP 包重排、任意对象复制或独立服务端游戏进程。

## 自动组队与对局记录

把模板 `game.bid` 的 `join_room()` 内 `const seats=0;` 改为 `const seats=2;`，或直接调用 `room.connect_match(endpoint,"yard","tag",2)`。可选模式为 `free`、`beacons`、`rollback`、`tag`，人数上限 2–8。进入 `playing` 后用 `room.room_name()` 读取服务器分配的房间名。

服务端为相同队列、玩法和人数上限优先补满已有房间。首次目标已确认的房间停止补位。指定房间与自动分配的房间隔离。加入消息可写成 `{"v":1,"op":"match","room":"yard","mode":"tag","seats":2}`。回复增加 `room`、`pool`、`mode`、`seats`，后续使用分配的 `room`。

```sh
tenon room --records matches.db --origin http://127.0.0.1:8000
tenon room history matches.db --pool yard --limit 20
tenon room history matches.db --json
tenon room history matches.db -o matches.html
```

仅显式启用 `--records` 时，最后一人离开、房间超时或服务正常关闭会把对局汇总写到本机 SQLite 文件。请使用专用路径。记录包含开局时间、队列、模式、加入人次、在线峰值、持续步数、首次同步用时、命中次数及关闭原因。不会记录玩家 ID、地址、租约、指定房间名或输入内容。报告按队列筛选，汇总统计全部符合条件的记录，列表默认展示最近 50 局，最多 1000 局。HTML 写入新文件。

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

## 本地移动预测和服务器判定

`room.rendered(id)` 用于绘制角色。它让自己在当前更新立即移动，其他玩家仍按两份快照插值。服务器确认输入时，本地从已确认坐标重新应用发出请求后的移动。每个轴都保存位移和两个边界，撞墙后再转向也能还原。常规偏差平缓消除，超过 1.5 米的位置跳转立即采用新值。连续 300 毫秒没收到确认就暂停预测。`room.correction()` 是剩余修正距离，单位为米。

- `room.position(id)` 始终读取插值结果。`room.target(id)` 始终是最近确认的位置。得分、拾取和伤害判定都要使用服务器规则。
- `room.connect(url,name)` 创建或加入普通移动房间。`room.connect_beacons(url,name)` 在加入时请求 `"mode":"beacons"`，同名房间模式不同返回 409。新版联机模板需要配套的房间服务。
- 信标的中心在地面坐标 (−4, 1.5) 和 (4, 1.5)，半径 1.8 米。玩家在圈内且按钮掩码最低位为 1 时点亮信标。服务端按 30 Hz 逐步检查，返回 `beacons` 数组。第一项由 `room.beacons()` 读取，0、1、2、3 分别表示全部熄灭、左侧亮、右侧亮、同时点亮。第二项由 `room.linked_at()` 读取，返回首次同时点亮的服务器步号，成功前为 −1。未加入该模式时两个接口均返回 −1。
- 转身离开圆环会改变实时灯光，首次成功的记录保留到房间清空。即使两次请求都错过成功的瞬间，新加入者仍能看到锁芯点亮。模板的 `assets/Yard.tnm` 可在编辑器里调整材质、布光和镜头。保持 `WestHalo`、`EastHalo` 两个光环和 `WestFillet`、`Subfloor` 两个参考材质节点的名字。服务端信标位置固定，改变圆盘位置时也要更新服务端。`game.bid` 控制角色和交互，`signals.bid` 管理光路与手柄反馈，`sounds.bid` 控制声音。

## 回滚和延迟补偿

`room.connect_rollback(url,name)` 和 `room.connect_tag(url,name)` 都提供信标。新版《信标庭院》使用 `tag`，客户端和房间服务须一起更新。同一个房间只能使用一个模式。

服务端收到移动输入后，按客户端估计的 `at` 步号回退该玩家的位置和信标，逐步推进到当前时刻。可修正的范围是当前步和之前六步，约 200 毫秒。步号不能早于加入时间或上次已采用的输入。各玩家独立移动，服务端只重算受影响的轨迹，超时会停止移动。玩法包含刚体相互碰撞时需要另外同步整局状态。

- `applied_at()` 返回本人最近一条已确认移动采用的服务器步号。`committed()` 返回不再允许更改的最后一步。最初七步返回 −1，此后为 `tick()-7`。
- 当前灯光可以被迟到的输入修正。只有越过回滚窗口才会写入首次连接时间 `linked_at()`。发奖励或写存档时以这个时间为准。
- `--watch yard` 增加 `applied`、`committed`、`tags`、`contact`。可同时运行 [两端脚本测试](../tests/bid/network.bid) 与 [乱序回放](../tests/cli/rollback.py) 排查输入顺序。

### 在庭院标记同伴

按 K、Shift 或触屏 ◎，沿移动方向尝试标记一名玩家。静止时自动对准最近的同伴。左上角的 TAG 显示本次连接的得分。该玩法与双信标独立，`--demo` 会自动尝试得一分。

1. 加入 `tag` 房间，在接收操作的那一帧调用 `room.tag(dx,dz)`。各轴范围是 −1 到 1，按千分之一量化后方向不能为零。调用成功仅表示已排队。下一次 `update` 将发送方向和最近收到的服务器步号。以 `room.target(id)` 对准，渲染插值和本地预测可能与这一帧不同。
2. 服务端只采纳最近七份快照中存在该玩家的请求。每人最多一条待判定请求，两次获准标记至少相隔 12 个服务器步。过期、重复或过早的请求不会得分。服务端在该步冻结后检查最长 12 米的射线，以半径 0.42 米的玩家圆盘为目标。先碰到的得分，重合时取目标编号较小的那位。当前示范地图没有墙体遮挡判定。
3. `tag_issued()` 是最后一次获准标记的输入序号。`tag_seq()` 是最后一次完成判定的序号，首次结果前为 0。序号改变时，用 `tag_at()` 查看对应步号，`tagged()` 查看目标编号，未命中返回 0。`score(id)` 返回当前分数，离开房间或模式不符时为 −1。断线再加入会分配新编号，分数重新计算。

回滚请求增加整数 `at`，标记请求还可增加 `"tag":[观测步,方向X,方向Z]`。回复的 `rollback` 为 `[6,采用步,已确认步]`。`tag` 对象包含按 `players` 排列的 `scores`、个人的 `issued:[序号,步号]` 和 `result:[序号,步号,目标]`。服务器保留最近结果，即使一次回复丢失也可以在后续快照读到。传输失败不会自动重放标记。

## 按实时节奏测试联机

桌面轻量客户端可用 `--headless --realtime` 驱动没有窗口的联机玩家。引擎用单调时钟按每秒 60 步运行，等待期间让出 CPU。`--stride` 只控制渲染间隔，最后不足一个间隔也会绘制。发生长时间停顿后会重新对齐时钟，避免集中补发陈旧输入。调试轨迹的每帧耗时包含等待时间，测渲染吞吐时请去掉 `--realtime`。

先启动房间服务。启动两个独立的客户端，分别指定截图名。以下例子跑 120 个逻辑步，在第 120 步绘制一次。用 `--watch yard` 可以记录每个检查点。

```sh
./game --headless --realtime --demo --no-audio --ticks 120 --stride 120 --capture last.png
```

## 传输与协议

`tenon.engine.networking.channel.Channel` 可单独对接自有 HTTP(S) 服务。每个游戏最多 8 个端点。`open(url,ms)` 接受 100–30000 毫秒，`post(text)` 接受 1–8192 字节的 UTF-8 文本。响应上限 32768 字节，不接受内嵌 NUL。用 `poll()` 读取非阻塞状态和 `reply`。0 为传输中，1 为空闲，100–599 表示 HTTP 状态，−1 至 −5 依次为传输失败、超时、超长、非法文本、已关闭。每次成功提交都会清空旧响应。

Linux 使用 libcurl，Windows 使用 WinHTTP，Web 使用浏览器 fetch。桌面网络线程不会回调 Bid，浏览器请求不会保留 Wasm 内存视图。连接不跟随重定向，不携带浏览器凭据。Linux 完整运行时和启用此模块的 Linux 轻量客户端依赖系统 `libcurl.so.4`。

开发房间接收 `POST /room`，正文为 UTF-8 JSON，类型为 `text/plain`。首条请求使用 `{"v":1,"room":"yard","op":"join"}`。回复含仅分配给本人的 `lease`，随后输入请求带此字段、`"op":"input"`、递增的 `seq`、整数轴 `x` 和 `z`（−1000 到 1000）以及 `buttons`。退出用 `"op":"leave"`。快照含 `v`、`tick`、`rate`、`you` 和 `players`，每行为 `[id,ack,x毫米,z毫米,buttons]`。错误码 409 表示满员或房间配置不匹配，410 表示席位失效，503 表示房间数已达上限。

调试跨端联机时，可在桌面加 `--watch 'yard:linked==1'`，在浏览器地址加 `?watch=yard%3Alinked%3D%3D1`。检查点会给出在线人数、服务器时钟、输入确认序号、联机错误码、剩余修正距离和目标状态。多人测试宜采用实时模式。固定帧导出按模拟步推进，速度受渲染负载影响，房间服务仍按真实时钟更新。

可运行 `ctest --test-dir build --output-on-failure -R '^network\.|portable.network|editor.ide_peers'`。后者需在 CMake 配置时加 `-DTENON_PORTABLE_TESTS=ON`。

## 长时间运行

在带完整 Bid 运行时的引擎里，房间客户端把八名玩家以内的快照保存为定长数值数组。加入成功后，发送和解析请求使用临时内存域，每次处理后立即回收。编译器单独安装且缺少运行时源码，或 32 个内存域都已占用时，仍可用普通分配路径。自行使用底层 `Channel` 的项目须自己管理文本生命周期。

Linux 单客户端在本机持续发送输入，比较相同服务端、相同 4,096 次确认的程序，常驻峰值约从 58 MiB 降到 19 MiB。延长到 32,768 次仍约 19 MiB。[自动测试](../tests/bid/net_load.bid)将游戏数据段限制为 64 MiB，完成 8,192 次确认。开发服务器还启用了 TCP_NODELAY。本机持久连接上，每次发送后等待响应，连续 72 次，丢弃前 8 次。三轮中位数分别从 42.01、41.07、41.00 毫秒降至 0.36、0.35、0.33 毫秒。该测试仅测回环请求，未模拟公网抖动。
