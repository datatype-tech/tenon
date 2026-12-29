#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <xinput.h>
#include "desktop.h"
#include "photo.h"

static int code(WPARAM k) {
    if (k < 128 && input.bindings.keys[k])
        return input.bindings.keys[k] - 1;
    switch (k) {
    case 'A':
    case VK_LEFT:
        return LEFT_KEY;
    case 'D':
    case VK_RIGHT:
        return RIGHT_KEY;
    case VK_UP:
        return UP_KEY | (input.orbit ? AIM_UP : UP_JUMP);
    case VK_DOWN:
        return DOWN_KEY | (input.orbit ? AIM_DOWN : 0);
    case 'I':
        return AIM_UP;
    case 'S':
        return AIM_DOWN;
    case VK_BACK:
        return BACK_KEY;
    case 'W':
        return (input.orbit || input.menu) ? AIM_UP : JUMP;
    case VK_SPACE:
        return JUMP;
    case 'J':
        return FIRE;
    case 'K':
    case VK_SHIFT:
        return DASH;
    case 'L':
        return GUARD;
    case VK_RETURN:
        return ACCEPT;
    case 'P':
        return PAUSE_KEY;
    case 'R':
        return RESTART;
    case 'M':
        return MUTE_KEY;
    case VK_ESCAPE:
        return BACK_KEY | EXIT_KEY;
    case VK_TAB:
        return NEXT_KEY;
    case VK_F3:
        return DEBUG_INFO;
    case VK_F4:
        return AA_KEY;
    case VK_F5:
        return FILTER_KEY;
    case VK_F6:
        return DEBUG_HOLD;
    case VK_F9:
        return VIEW_KEY;
    case VK_F8:
        return PHOTO_KEY;
    case VK_F7:
        return DEBUG_STEP;
    case VK_F1:
        return PICTURE_KEY;
    case VK_F2:
        return SETTINGS;
    default:
        return 0;
    }
}

void port_rumble_route(HWND window, DWORD index);
static DWORD active = XUSER_MAX_COUNT;
static int held[256];
void port_mouse_leave(void);
void port_reset_keys(void) {
    active = XUSER_MAX_COUNT;
    port_rumble_route(NULL, active);
    memset(held, 0, sizeof(held));
    input.edge = (input.mouse & FIRE) ? RELEASE : 0;
    input.x = input.y = -1;
    input.forward = input.turn = 0;
    port_mouse_leave();
    input.held = input.controller = input.mouse = input.move = input.aim = 0;
}
void port_press(int key, bool down) {
    if ((unsigned)key >= 256)
        return;
    if (down)
        input.device = 0;
    held[key] = down ? code(key) : 0;
    int mask = 0;
    for (int i = 0; i < 256; ++i)
        mask |= held[i];
    input.edge |= mask & ~input.held;
    input.held = mask;
}

static int xbox(XINPUT_GAMEPAD p) {
    WORD k = p.wButtons;
    int bits = 0;
    if (abs(p.sThumbLX) > abs(input.move))
        input.move = p.sThumbLX;
    if (input.dual && abs(p.sThumbLY) > abs(input.forward))
        input.forward = p.sThumbLY;
    if (input.dual && abs(p.sThumbRX) > abs(input.turn))
        input.turn = p.sThumbRX;
    if (abs(p.sThumbRY) > abs(input.aim))
        input.aim = p.sThumbRY;
    if (k & XINPUT_GAMEPAD_DPAD_LEFT)
        bits |= LEFT_KEY;
    if (k & XINPUT_GAMEPAD_DPAD_RIGHT)
        bits |= RIGHT_KEY;
    if (p.sThumbLX < -15000)
        bits |= SLIDE_LEFT;
    if (p.sThumbLX > 15000)
        bits |= SLIDE_RIGHT;
    if (k & XINPUT_GAMEPAD_DPAD_UP)
        bits |= UP_KEY | (input.orbit ? AIM_UP : 0);
    if (k & XINPUT_GAMEPAD_DPAD_DOWN)
        bits |= DOWN_KEY | (input.orbit ? AIM_DOWN : 0);
    if (p.sThumbLY > 9400)
        bits |= UP_KEY;
    if (p.sThumbLY < -9400)
        bits |= DOWN_KEY;
    static const WORD buttons[] = {XINPUT_GAMEPAD_A,
                                   XINPUT_GAMEPAD_B,
                                   XINPUT_GAMEPAD_X,
                                   XINPUT_GAMEPAD_Y,
                                   XINPUT_GAMEPAD_LEFT_SHOULDER,
                                   XINPUT_GAMEPAD_RIGHT_SHOULDER};
    for (int i = 0; i < 6; ++i)
        if (k & buttons[i])
            bits |= port_face(&input.bindings, i);
    if (p.bLeftTrigger > 51)
        bits |= port_face(&input.bindings, 6);
    if (p.bRightTrigger > 51)
        bits |= port_face(&input.bindings, 7);
    if (k & XINPUT_GAMEPAD_START)
        bits |= (k & XINPUT_GAMEPAD_LEFT_SHOULDER) ? PICTURE_KEY : ACCEPT;
    if (k & XINPUT_GAMEPAD_BACK)
        bits |= SETTINGS;
    return bits;
}

int port_hid_pad(void);
int port_pad(HWND window) {
    input.move = input.aim = input.forward = input.turn = 0;
    if (GetForegroundWindow() != window) {
        active = XUSER_MAX_COUNT;
        port_rumble_route(NULL, active);
        return 0;
    }
    static ULONGLONG next[XUSER_MAX_COUNT];
    ULONGLONG now = GetTickCount64();
    int bits = 0;
    bool connected = false;
    for (DWORD i = 0; i < XUSER_MAX_COUNT; ++i) {
        if (next[i] > now)
            continue;
        XINPUT_STATE state;
        if (XInputGetState(i, &state) != ERROR_SUCCESS) {
            if (i == active)
                active = XUSER_MAX_COUNT;
            next[i] = now + 1000;
            continue;
        }
        connected = true;
        int mask = xbox(state.Gamepad);
        if (mask || abs(state.Gamepad.sThumbLX) > 5242 || abs(state.Gamepad.sThumbRY) > 5570 ||
            (input.dual &&
             (abs(state.Gamepad.sThumbRX) > 5570 || abs(state.Gamepad.sThumbLY) > 5570)))
            active = i;
        bits |= mask;
    }
    if (bits || abs(input.move) > 5242 || abs(input.aim) > 5570 || abs(input.turn) > 5570 ||
        abs(input.forward) > 5570)
        input.device = 4;
    else if (!connected && input.device == 4)
        input.device = 0;
    bits |= port_hid_pad();
    if (input.dual)
        port_turn_keys(GetKeyState('Q') < 0, GetKeyState('E') < 0);
    port_rumble_route(window, input.device == 4 ? active : XUSER_MAX_COUNT);
    return bits;
}
