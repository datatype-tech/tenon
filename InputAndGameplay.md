# 输入与玩法基础

本文记录 Tenon 输入模块的边界、每帧调用顺序和玩法示例的分层方式。设计目标来自
[DESIGN.md](DESIGN.md#83-输入)：游戏逻辑读动作，不读平台按键；键鼠和手柄共享同一套
动作；输入后端保持平台无关。当前实现先完成 C ABI、键鼠、单手柄、动作映射和震动，
配置化重绑定、IME、脚本绑定和编辑器面板仍在后续阶段。

## 1. 模块边界

输入是独立模块，不依赖窗口、渲染或 Mortis：

```text
include/tenon/TenonInput.h  公共 C ABI
input/InputSystem.h         内部状态与动作表
input/InputSystem.cpp       上下文、帧边界、事件归并
input/InputActions.cpp      动作定义、查找和求值
input/InputBindings.cpp     键、鼠标、手柄绑定
input/InputGamepad.cpp      SDL3 手柄轮询与震动
input/InputQueries.cpp      只读查询
tests/InputSystemTest.c     无窗口、无 SDL 初始化的确定性测试
```

公共头只暴露 `TenonInput` 不透明句柄、稳定枚举和 `TenonEvent`；SDL 类型不会越过 C
边界。输入上下文不拥有窗口、不初始化视频，也不参与事件泵。应用把
`tenon_engine_poll_event` 返回的事件传入即可，因此事件也可以来自录制、回放或测试。

## 2. 每帧契约

```c
TenonInputDesc desc = { sizeof(TenonInputDesc), 1 };
TenonInput* input = tenon_input_create(&desc);

uint32_t move = 0;
TenonInputActionDesc action = {
    sizeof(TenonInputActionDesc), "move_forward", 0.18f };
tenon_input_define_action(input, &action, &move);
tenon_input_bind_key(input, move, TENON_KEY_W);
tenon_input_bind_gamepad_axis(
    input, move, TENON_GAMEPAD_AXIS_LEFT_Y, -1.0f);

tenon_input_begin_frame(input, delta_seconds);
while (tenon_engine_poll_event(engine, &event) == TENON_OK &&
       event.type != TENON_EVENT_NONE) {
    tenon_input_process_event(input, &event);
}
tenon_input_end_frame(input);

float forward = tenon_input_action_value(input, move);
```

- `begin_frame` 保存上一帧动作状态、清空边沿标志和鼠标帧增量。
- `process_event` 只更新原始设备状态，不直接产生动作边沿。
- `end_frame` 轮询手柄、重新求值动作，并计算 `pressed` / `released`。
- 查询应在 `end_frame` 之后进行；`pressed` 只在按键首次跨过 0.5 阈值的那一帧为真。

## 3. 动作模型

动作 id 从 1 开始，最多 64 个；每个动作最多 8 个绑定。`tenon_input_find_action`
按名称查找，为后续脚本层按动作名访问保留稳定入口。

绑定分三类：

| 类型 | 贡献 |
| --- | --- |
| 键盘 / 鼠标键 / 手柄键 | 按下时贡献 1 |
| 鼠标增量 | `pixels * scale`，保留符号和幅度，可大于 1 |
| 手柄轴 | 应用动作 deadzone 后 `[-1, 1] * scale` |

同一个动作的贡献相加。数字键和摇杆同时输入时数值可以大于 1，调用方按玩法需要
裁切；`down` 统一按 `|value| >= 0.5` 判断。鼠标增量动作不会在帧内被归一化，适合
作为视角速率，示例则直接读取鼠标增量并与手柄视角动作组合。

`WINDOW_FOCUS_LOST` 会清空键盘和鼠标键状态，避免切出窗口后角色继续移动。手柄仍可
继续驱动动作，是否暂停由玩法层决定。`tenon_input_reset` 用于场景切换或读档时清空
全部输入状态。

## 4. 手柄

引擎初始化时尝试启动 SDL gamepad 子系统；失败不会阻断窗口和键鼠输入。输入上下文
在启用 gamepad 后轮询当前连接的第一个手柄，检测插拔并更新按键、摇杆和扳机。公共
枚举使用 SOUTH/EAST/WEST/NORTH 等中性名称，避免把 Xbox 字母写进玩法代码。

```c
if (tenon_input_gamepad_connected(input)) {
    tenon_input_set_gamepad_rumble(input, 0.35f, 0.15f, 180);
}
tenon_input_stop_gamepad_rumble(input);
```

震动强度会裁切到 `[0, 1]`，`duration_ms` 为 0 时立即停止。多手柄槽位、触觉反馈和
SDL 传感器数据尚未暴露。

## 5. 示例分层

可玩画廊不再把输入、碰撞和渲染堆在一个 300 行文件里：

```text
samples/GameSample.c     参数解析和主循环
samples/GameSession.h    会话状态与动作 id
samples/GameSession.c    引擎/窗口/场景/输入初始化，重置和收集
samples/GameFrame.c      事件归并、视角、移动、碰撞、帧提交
samples/GalleryWorld.h   共享美术世界的声明
samples/GalleryWorld.c   程序化石廊、材质和障碍物
```

示例的绑定表：

| 动作 | 键鼠 | 手柄 |
| --- | --- | --- |
| `move_forward` / `move_back` | W / S | 左摇杆 Y |
| `move_left` / `move_right` | A / D | 左摇杆 X |
| `sprint` | 左 Shift | 右肩键 |
| `look_x` / `look_y` | 相对鼠标 | 右摇杆 |
| `reset` | R | Back |

`GameFrame.c` 在 `end_frame` 之后读取动作和鼠标增量，移动使用带长度的模拟量，
碰撞仍由关卡提供。这样输入模块可以替换成回放或测试源，而玩法代码不需要改。

## 6. 与 DESIGN 的差距

已经对齐：

- 键鼠与手柄统一动作映射，玩法读动作而不是平台按键。
- 公共 API 平台无关，无 SDL 类型泄漏。
- 手柄震动接口。
- 输入模块无窗口、可无头测试。

仍需实现：

- 从项目配置或 TML 读取绑定，支持运行时重绑定和冲突检测。
- 脚本层按动作名访问；当前只提供稳定的名称查找。
- IME、文本输入、手柄导航、UI 焦点和可访问性。
- 多手柄槽位、动作上下文（游戏/菜单/载具）和输入录制回放。
- 角色控制器、物理查询和动画状态机；输入只是玩法层的第一块基础。

## 7. 验证

```sh
cmake --build build-release --target tenon_input_test tenon_game_sample --parallel 2
./build-release/tenon_input_test
SDL_VIDEODRIVER=offscreen ./build-release/samples/tenon_game_sample --frames 3
ctest --test-dir build-release -R 'tenon_input|tenon_engine_abi|tenon_source_length'
```

输入测试不初始化 SDL 或 Vulkan，覆盖动作定义、名称查找、绑定、边沿、鼠标增量、
焦点丢失清空、无效描述和无效事件。
