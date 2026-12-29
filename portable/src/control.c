#ifndef __wasm__
#include "desktop.h"
#include "pace.h"
#include "photo.h"
#include <math.h>

Input input = {.x = -1, .y = -1, .running = true};
int config[OPTIONS] = {
    0, 0, 0, -1, 0, 0, -1, -1, 2, [EFFECTS] = 1, [ANTIALIAS] = -1, [FILTER_GAIN] = 75};
int limit, stride;

// Desktop windows have no host page or on-screen touch controls.
int32_t tenon_port_pad(int32_t kind, int32_t mask, const char* mark, const char* label) {
    if (kind == -2) {
        input.orbit = mask != 0;
        input.dual = mask == 2;
    }
    if (kind == -4)
        input.modal = mask != 0;
    if (kind == -3)
        return port_bind(&input.bindings, mark, mask);
    (void)label;
    return 1;
}
int32_t tenon_port_option(int32_t index) {
    return (unsigned)index < OPTIONS ? config[index] : 0;
}
int32_t tenon_port_progress(int32_t completed, int32_t total) {
    (void)completed;
    (void)total;
    if (!headless)
        port_poll();
    return input.running ? 1 : 0;
}
int32_t tenon_port_input(int32_t index) {
    int state[] = {(input.held | input.controller | port_mouse_mask(&input.bindings, input.mouse)) &
                       ~(PICTURE_KEY | DEBUG_INFO | DEBUG_HOLD | DEBUG_STEP | PHOTO_KEY | AA_KEY |
                         FILTER_KEY | VIEW_KEY),
                   input.edge,
                   input.x,
                   input.y,
                   input.move,
                   input.aim,
                   input.device,
                   input.wheel,
                   input.origin_x,
                   input.origin_y,
                   port_skip_draw,
                   input.forward,
                   input.turn,
                   (int)lround(input.pointer.dx * 65536),
                   (int)lround(input.pointer.dy * 65536),
                   input.pointer.cancel,
                   input.pointer.locked};
    return (unsigned)index < sizeof(state) / sizeof(*state) ? state[index] : 0;
}

void port_button(int code, bool pressed) {
    if (pressed) {
        if (code == FIRE) {
            input.origin_x = input.x;
            input.origin_y = input.y;
        }
        input.edge |=
            port_mouse_mask(&input.bindings, code) & ~port_mouse_mask(&input.bindings, input.mouse);
        input.mouse |= code;
    } else
        input.mouse &= ~code;
}
Box2 port_letterbox(int w, int h) {
    if (w < 1 || h < 1)
        return (Box2){0, 0, 1, 1};
    double s = fmin((double)w / screen.width, (double)h / screen.height);
    int x = high(1, round(screen.width * s)), y = high(1, round(screen.height * s));
    return (Box2){(w - x) / 2, (h - y) / 2, x, y};
}
void port_mouse(int x, int y, Box2 b) {
    input.x = (int)floor((x - b.x) * (double)screen.width / b.w);
    input.y = (int)floor((y - b.y) * (double)screen.height / b.h);
}
#endif
