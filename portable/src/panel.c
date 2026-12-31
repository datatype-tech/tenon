#ifndef __wasm__
#include "panel.h"
#include "neural.h"
#include "inspect.h"
#include "screen.h"
#include "render.h"
#include <math.h>
#include <stdio.h>

static void read_current(GraphicsPanel* p) {
    p->en = config[ENGLISH] == 1;
    p->value[RESOLUTION] = port_ray_setting();
    p->value[SAMPLING] = config[ANTIALIAS];
    p->value[TEXTURE] = config[ANISOTROPY];
    p->value[QUALITY] = config[EFFECTS];
    p->value[LOOK] = config[FILTER];
    p->value[AMOUNT] = config[FILTER_GAIN];
    p->value[CHANNEL] = port_channel;
    panel_tuning(p);
}

static int apply(GraphicsPanel* p) {
    bool active = neural.active;
    int ready = panel_reconfigure(p);
    tenon_rt_reset_history(1);
    if (ready <= 0)
        return ready;
    int width = p->value[RESOLUTION];
    if (width != port_ray_setting() || active != neural.active) {
        config[RAY_WIDTH] = width;
        port_video_defaults();
    }
    config[ANTIALIAS] = p->value[SAMPLING];
    config[ANISOTROPY] = p->value[TEXTURE];
    config[EFFECTS] = p->value[QUALITY];
    config[FILTER] = p->value[LOOK];
    config[FILTER_GAIN] = p->value[AMOUNT];
    port_set_channel(p->value[CHANNEL]);
    panel_save(p);
    return 1;
}

static int width_step(int old, int step, int width) {
    /** Retain custom CLI sizes until the user actually changes this row. */
    static const int sizes[] = {0,   96,  160,  240,  320,  480,  640,
                                800, 960, 1280, 1600, 1920, 2560, 3200};
    int lower = -1, upper = -1;
    for (unsigned i = 0; i < sizeof(sizes) / sizeof(*sizes); i++) {
        int next = sizes[i];
        if (next >= width)
            break;
        if (old < 0 || next < old)
            lower = next;
        if (upper < 0 && next > old)
            upper = next;
    }
    return step > 0 ? upper : lower;
}

static void edit(GraphicsPanel* p, int step) {
    if (panel_locked(p, p->row))
        return;
    p->rejected = false;
    if (p->advanced) {
        panel_change(p, step);
        return;
    }
    int* v = p->value + p->row;
    const int counts[ROWS] = {0, 5, 0, 3, 8, 0, VIEW_COUNT};
    if (p->row == RESOLUTION)
        *v = width_step(*v, step, screen.width);
    else if (p->row == TEXTURE)
        *v = step > 0 ? (*v == 16 ? 1 : *v * 2) : (*v == 1 ? 16 : *v / 2);
    else if (p->row == AMOUNT) {
        if (p->value[LOOK])
            *v = low(100, high(0, *v + 5 * step));
    } else
        *v = (*v + step + counts[p->row]) % counts[p->row];
}

static int handle(GraphicsPanel* p) {
    int keys = input.edge;
    if (keys & (BACK_KEY | EXIT_KEY))
        return -1;
    if (keys & (PICTURE_KEY | ACCEPT | JUMP))
        return 1;
    if (p->has_ngx && (keys & (NEXT_KEY | PAUSE_KEY))) {
        panel_tab(p);
        return 0;
    }
    if (keys & (DOWN_KEY | AIM_DOWN | NEXT_KEY))
        p->row = (p->row + 1) % ROWS;
    if (keys & (UP_KEY | AIM_UP))
        p->row = (p->row + ROWS - 1) % ROWS;
    if (keys & (RIGHT_KEY | SLIDE_RIGHT))
        edit(p, 1);
    if (keys & (LEFT_KEY | SLIDE_LEFT))
        edit(p, -1);
    if ((keys & PRESS) || input.wheel) {
        int x = (int)floorf(((keys & PRESS ? input.origin_x : input.x) - p->x) / p->scale);
        int y = (int)floorf(((keys & PRESS ? input.origin_y : input.y) - p->y) / p->scale);
        if (x < 0 || x >= PANEL_W)
            return 0;
        if (p->has_ngx && (keys & PRESS) && y > 12 && y < 62 && x >= 240)
            panel_tab(p);
        else if (y >= FIRST_ROW && y < FIRST_ROW + ROW_H * ROWS) {
            p->row = (y - FIRST_ROW) / ROW_H;
            if (input.wheel)
                edit(p, input.wheel > 0 ? 1 : -1);
            else if (x >= 183)
                edit(p, x < 296 ? -1 : 1);
        } else if ((keys & PRESS) && y >= FOOTER + 10 && y < FOOTER + 62) {
            if (x >= 23 && x < 201)
                return -1;
            if (x >= 215 && x < 399)
                return 1;
        }
    }
    return 0;
}

static bool modal(GraphicsPanel* p, const uint32_t* original, size_t bytes) {
    int last = -1;
    bool redraw = true;
    double update = 0;
    bool opening = (input.controller & PICTURE_KEY) != 0;
    for (;;) {
        /** No simulation, camera motion or temporal samples during the menu. */
        if (redraw || last != input.device || port_seconds() >= update) {
            memcpy(screen.pixels, original, bytes);
            panel_draw(p);
            if (!port_present())
                return false;
            last = input.device;
            update = port_seconds() + .25;
        }
        input.edge = input.wheel = 0;
        port_idle();
        port_poll();
        if (!input.running)
            return false;
        /** Releasing L1 before Options changes the same held button into
         * Accept. Ignore that transition until the opening chord ends. */
        if (opening) {
            opening = (input.controller & (ACCEPT | PICTURE_KEY)) != 0;
            input.edge &= ~(ACCEPT | PICTURE_KEY);
        }
        int action = handle(p);
        if (action) {
            int accepted = action > 0 ? apply(p) : 1;
            if (accepted < 0)
                return false;
            /** A click, Escape or gamepad confirm belongs to the panel only. */
            while (input.running && (((input.held | input.controller) &
                                      (ACCEPT | JUMP | BACK_KEY | EXIT_KEY | PICTURE_KEY)) ||
                                     (input.mouse & FIRE))) {
                port_idle();
                port_poll();
            }
            if (accepted)
                return input.running;
            redraw = true;
            continue;
        }
        redraw = input.edge || input.wheel;
    }
}

bool port_panel(void) {
    GraphicsPanel p = {0};
    read_current(&p);
    p.scale = fminf(screen.width / 462.f, screen.height / 594.f);
    p.w = panel_px(&p, PANEL_W);
    p.h = panel_px(&p, PANEL_H);
    p.x = screen.width - (int)roundf((PANEL_W + 26) * p.scale);
    p.y = (screen.height - (int)roundf(PANEL_H * p.scale)) / 2;
    size_t bytes = (size_t)screen.width * screen.height * sizeof(uint32_t);
    uint32_t* original = malloc(bytes);
    p.latin = tenon_screen_font("tenon/panel/Latin.ttf");
    p.han = tenon_screen_font("tenon/panel/Han.ttf");
    bool ok = true;
    if (original && p.latin && p.han) {
        memcpy(original, screen.pixels, bytes);
        input.menu = true;
        ok = modal(&p, original, bytes);
        input.menu = false;
        memcpy(screen.pixels, original, bytes);
    } else
        fputs("Tenon: cannot allocate graphics panel\n", stderr);
    tenon_screen_release(p.latin);
    tenon_screen_release(p.han);
    free(original);
    input.edge = input.wheel = 0;
    return ok;
}
#endif
