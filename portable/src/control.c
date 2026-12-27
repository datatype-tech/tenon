#ifndef __wasm__
#include "desktop.h"
#include <math.h>

void port_button(int code, bool pressed) {
    if (pressed) {
        if (code == FIRE) {
            input.origin_x = input.x;
            input.origin_y = input.y;
        }
        input.edge |= code & ~input.mouse;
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
