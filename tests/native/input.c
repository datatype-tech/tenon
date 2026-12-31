#include "text_sdl.h"
#include <string.h>
#include <SDL3/SDL.h>
#include <stdio.h>

#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%d: %s failed (%s)\n", __LINE__, #expr, SDL_GetError());              \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

static Uint16 slow, fast;
static bool SDLCALL motors(void* data, Uint16 lo, Uint16 hi) {
    (void)data;
    slow = lo;
    fast = hi;
    return true;
}

int main(void) {
    CHECK(tenon_platform_open(80, 64, "Tenon input"));
    CHECK(tenon_platform_poll() == 1);
    const int key = tenon_platform_scancode("W");
    CHECK(key == SDL_SCANCODE_W);
    SDL_Event press = {.key = {.type = SDL_EVENT_KEY_DOWN, .scancode = key, .down = true}};
    SDL_Event up = {.key = {.type = SDL_EVENT_KEY_UP, .scancode = key}};
    CHECK(SDL_PushEvent(&press) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_button(0, key) == 3);
    CHECK(SDL_PushEvent(&press) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_button(0, key) == 1);
    CHECK(SDL_PushEvent(&up) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_button(0, key) == 4);
    CHECK(SDL_PushEvent(&press) && SDL_PushEvent(&up) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_button(0, key) == 6);

    SDL_Event click = {.button = {.type = SDL_EVENT_MOUSE_BUTTON_DOWN,
                                  .button = SDL_BUTTON_LEFT,
                                  .down = true,
                                  .x = 5,
                                  .y = 8}};
    SDL_Event wheel = {.wheel = {.type = SDL_EVENT_MOUSE_WHEEL, .y = 2}};
    SDL_Event move = {.motion = {.type = SDL_EVENT_MOUSE_MOTION, .x = 42, .xrel = 7, .yrel = -3}};
    CHECK(SDL_PushEvent(&press) && SDL_PushEvent(&click) && SDL_PushEvent(&wheel));
    CHECK(SDL_PushEvent(&move) && SDL_PushEvent(&move) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_button(1, SDL_BUTTON_LEFT) == 3);
    CHECK(tenon_platform_axis(1, 0) == 42 && tenon_platform_axis(1, 2) == 14);
    CHECK(tenon_platform_axis(1, 3) == -6 && tenon_platform_axis(1, 5) == 2);
    CHECK(tenon_platform_pointer(0) == 42 && tenon_platform_pointer(1) == 0);
    CHECK(tenon_platform_pointer(2) == 5 && tenon_platform_pointer(3) == 8);
    CHECK(tenon_platform_device() == 2);
    CHECK(tenon_platform_resize(160, 64));
    /** X11 sends the configuration and synthesized mouse motion asynchronously. */
    SDL_Rect size;
    SDL_Window* window = text_viewport(&size);
    CHECK(window && SDL_SyncWindow(window));
    CHECK(tenon_platform_poll() == 1);
    move.motion.x = 20;
    CHECK(SDL_PushEvent(&move) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_pointer(0) < 0);
    move.motion.x = 120;
    CHECK(SDL_PushEvent(&move) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_pointer(0) < 0);
    move.motion.x = 80;
    CHECK(SDL_PushEvent(&move) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_pointer(0) == 40);
    SDL_Event lost = {.type = SDL_EVENT_WINDOW_FOCUS_LOST};
    CHECK(SDL_PushEvent(&lost) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_button(0, key) == 4 && tenon_platform_button(1, SDL_BUTTON_LEFT) == 4);
    CHECK(tenon_platform_axis(1, 2) == 0 && tenon_platform_axis(1, 5) == 0);

    CHECK(!tenon_platform_rumble(1, 1, 1));
    SDL_VirtualJoystickDesc pad = {.version = sizeof(pad),
                                   .type = SDL_JOYSTICK_TYPE_GAMEPAD,
                                   .naxes = SDL_GAMEPAD_AXIS_COUNT,
                                   .nbuttons = SDL_GAMEPAD_BUTTON_COUNT,
                                   .Rumble = motors,
                                   .name = "Tenon virtual pad"};
    SDL_JoystickID id = SDL_AttachVirtualJoystick(&pad);
    CHECK(id && tenon_platform_poll() == 1);
    SDL_Joystick* joystick = SDL_OpenJoystick(id);
    CHECK(joystick && SDL_SetJoystickVirtualAxis(joystick, SDL_GAMEPAD_AXIS_LEFTX, -32768));
    CHECK(SDL_SetJoystickVirtualButton(joystick, SDL_GAMEPAD_BUTTON_SOUTH, true));
    SDL_UpdateJoysticks();
    CHECK(tenon_platform_poll() == 1);
    CHECK(tenon_platform_device() == 4);
    CHECK(tenon_platform_axis(2, SDL_GAMEPAD_AXIS_LEFTX) == -1);
    CHECK(tenon_platform_button(2, SDL_GAMEPAD_BUTTON_SOUTH) == 3);
    SDL_Event gained = {.type = SDL_EVENT_WINDOW_FOCUS_GAINED};
    CHECK(SDL_PushEvent(&gained) && tenon_platform_poll() == 1);
    CHECK(!tenon_platform_rumble(-1, 1, 1) && !tenon_platform_rumble(1, 65536, 1));
    CHECK(!tenon_platform_rumble(1, 1, 1001));
    CHECK(tenon_platform_rumble(1250, 32000, 300) && slow == 1250 && fast == 32000);
    CHECK(tenon_platform_rumble(64000, 200, 300) && slow == 64000 && fast == 200);
    CHECK(SDL_PushEvent(&lost) && tenon_platform_poll() == 1);
    CHECK(!slow && !fast && !tenon_platform_rumble(1250, 1, 10));
    CHECK(SDL_PushEvent(&gained) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_rumble(122, 321, 20) && slow == 122 && fast == 321);
    CHECK(tenon_platform_rumble(0, 0, 0) && !slow && !fast);
    SDL_CloseJoystick(joystick);
    CHECK(SDL_DetachVirtualJoystick(id) && tenon_platform_poll() == 1);
    CHECK(tenon_platform_device() == 0);
    CHECK(!tenon_platform_rumble(100, 500, 40));
    CHECK(tenon_platform_axis(2, SDL_GAMEPAD_AXIS_LEFTX) == 0);
    CHECK(!(tenon_platform_button(2, SDL_GAMEPAD_BUTTON_SOUTH) & 1));

    CHECK(!tenon_platform_writing(2, .5, .1, .04));
    CHECK(tenon_platform_writing(1, .5, .1, .04));
    CHECK(tenon_platform_writing(2, .6, .2, .04));
    SDL_Event ime = {.edit = {.type = SDL_EVENT_TEXT_EDITING, .text = "shui", .start = 2}};
    SDL_Event commit = {.text = {.type = SDL_EVENT_TEXT_INPUT, .text = "水🌊"}};
    SDL_Event enter = {.key = {.type = SDL_EVENT_KEY_DOWN, .scancode = SDL_SCANCODE_RETURN}};
    SDL_Event shift = {.key = {.type = SDL_EVENT_KEY_DOWN,
                               .scancode = SDL_SCANCODE_LEFT,
                               .repeat = true,
                               .mod = SDL_KMOD_SHIFT | SDL_KMOD_CTRL}};
    CHECK(SDL_PushEvent(&press) && SDL_PushEvent(&ime) && SDL_PushEvent(&enter));
    CHECK(SDL_PushEvent(&commit) && SDL_PushEvent(&shift) && SDL_PushEvent(&enter));
    CHECK(tenon_platform_poll() == 1 && !tenon_platform_button(0, key));
    CHECK(tenon_platform_edit() == TEXT_PREEDIT && tenon_platform_mark() == 2);
    CHECK(tenon_platform_scalar() == 's' && tenon_platform_scalar() == 'h');
    CHECK(tenon_platform_edit() == TEXT_COMMIT && tenon_platform_scalar() == 0x6c34);
    CHECK(tenon_platform_scalar() == 0x1f30a && !tenon_platform_scalar());
    CHECK(tenon_platform_edit() == (TEXT_LEFT | TEXT_SHIFT | TEXT_CTRL));
    CHECK(tenon_platform_edit() == TEXT_ACCEPT && !tenon_platform_edit());
    CHECK(tenon_platform_clipboard(1, "灯塔"));
    SDL_Event paste = {
        .key = {.type = SDL_EVENT_KEY_DOWN, .scancode = SDL_SCANCODE_V, .mod = SDL_KMOD_CTRL}};
    CHECK(SDL_PushEvent(&paste) && tenon_platform_poll());
    CHECK(tenon_platform_edit() == TEXT_COMMIT && tenon_platform_scalar() == 0x706f);
    CHECK(tenon_platform_scalar() == 0x5854 && !tenon_platform_scalar());
    CHECK(SDL_PushEvent(&ime) && SDL_PushEvent(&lost) && tenon_platform_poll());
    CHECK(tenon_platform_edit() == TEXT_PREEDIT && !tenon_platform_scalar());
    CHECK(!tenon_platform_edit());
    text_post(TEXT_COMMIT, "\xc0\x80\xed\xa0\x80\xf4\x90\x80\x80x", 0);
    CHECK(tenon_platform_edit() == TEXT_COMMIT && tenon_platform_scalar() == 'x');
    CHECK(!tenon_platform_scalar());
    char full[TEXT_CAP + 5];
    memset(full, 'a', TEXT_CAP - 1);
    memcpy(full + TEXT_CAP - 1, "🌊", 5);
    text_post(TEXT_COMMIT, full, 0);
    CHECK(tenon_platform_edit() == TEXT_COMMIT);
    for (int i = 0; i < TEXT_CAP - 1; ++i)
        CHECK(tenon_platform_scalar() == 'a');
    CHECK(!tenon_platform_scalar());
    CHECK(SDL_PushEvent(&commit) && tenon_platform_poll());
    CHECK(tenon_platform_writing(0, 0, 0, 0) && !tenon_platform_edit());
    CHECK(SDL_PushEvent(&press) && tenon_platform_poll() && tenon_platform_button(0, key) == 3);

    SDL_Event quit = {.type = SDL_EVENT_QUIT};
    CHECK(SDL_PushEvent(&quit) && tenon_platform_poll() == 0);
    tenon_platform_close();
    CHECK(tenon_platform_poll() == -1);
    return 0;
}
