#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <xinput.h>
#include "desktop.h"
#include "photo.h"

static int code(WPARAM k) {
    switch (k) {
    case 'A':
    case VK_LEFT:
        return LEFT_KEY;
    case 'D':
    case VK_RIGHT:
        return RIGHT_KEY;
    case VK_UP:
        return UP_KEY | UP_JUMP;
    case VK_DOWN:
        return DOWN_KEY;
    case 'I':
        return AIM_UP;
    case 'S':
        return AIM_DOWN;
    case VK_BACK:
        return BACK_KEY;
    case 'W':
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
    case VK_F8:
        return PHOTO_KEY;
    case VK_F7:
        return DEBUG_STEP;
    case VK_F2:
        return SETTINGS;
    default:
        return 0;
    }
}

static int held[256];
void port_reset_keys(void) {
    memset(held, 0, sizeof(held));
    input.held = input.controller = input.mouse = input.move = input.aim = 0;
}
void port_press(int key, bool down) {
    if ((unsigned)key >= 256)
        return;
    held[key] = down ? code(key) : 0;
    int mask = 0;
    for (int i = 0; i < 256; ++i)
        mask |= held[i];
    input.edge |= mask & ~input.held;
    input.held = mask;
}

int port_pad(HWND window) {
    input.move = input.aim = 0;
    XINPUT_STATE state;
    if (GetForegroundWindow() != window || XInputGetState(0, &state) != ERROR_SUCCESS)
        return 0;
    XINPUT_GAMEPAD p = state.Gamepad;
    WORD k = p.wButtons;
    int bits = 0;
    input.move = p.sThumbLX;
    input.aim = p.sThumbRY;
    if (k & XINPUT_GAMEPAD_DPAD_LEFT)
        bits |= LEFT_KEY;
    if (k & XINPUT_GAMEPAD_DPAD_RIGHT)
        bits |= RIGHT_KEY;
    if (p.sThumbLX < -15000)
        bits |= SLIDE_LEFT;
    if (p.sThumbLX > 15000)
        bits |= SLIDE_RIGHT;
    if (p.sThumbLY > 9400 || (k & XINPUT_GAMEPAD_DPAD_UP))
        bits |= UP_KEY;
    if (p.sThumbLY < -9400 || (k & XINPUT_GAMEPAD_DPAD_DOWN))
        bits |= DOWN_KEY;
    if (k & XINPUT_GAMEPAD_A)
        bits |= JUMP;
    if ((k & XINPUT_GAMEPAD_X) || p.bRightTrigger > 51)
        bits |= FIRE;
    if (k & XINPUT_GAMEPAD_B)
        bits |= GUARD | BACK_KEY;
    if (p.bLeftTrigger > 51)
        bits |= GUARD;
    if (k & XINPUT_GAMEPAD_RIGHT_SHOULDER)
        bits |= DASH;
    if (k & XINPUT_GAMEPAD_Y)
        bits |= PAUSE_KEY;
    if (k & XINPUT_GAMEPAD_START)
        bits |= ACCEPT;
    if (k & XINPUT_GAMEPAD_BACK)
        bits |= SETTINGS;
    return bits;
}
