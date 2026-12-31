#include "draw.h"
#include "panorama.h"
#include "environment.h"

static unsigned hash(unsigned k) {
    k ^= k >> 16;
    k *= 0x7feb352d;
    k ^= k >> 15;
    k *= 0x846ca68b;
    return k ^ (k >> 16);
}
static float grid(int x, int y) {
    return (hash(x * 137u + y * 7169u) & 65535) / 65535.0f;
}
static float noise(float x, float y) {
    int i = floorf(x), j = floorf(y);
    float u = x - i, v = y - j;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    return (1 - v) * ((1 - u) * grid(i, j) + u * grid(i + 1, j)) +
           v * ((1 - u) * grid(i, j + 1) + u * grid(i + 1, j + 1));
}

V3 port_background(V3 d) {
    if (!view.mode && view.dome.image.width)
        return panorama_sky(d, 0);
    float lift = sqrtf(sat(d.y));
    V3 sky = mix(view.horizon, view.top, sat(lift * 1.35f));
    if (!view.mode)
        return d.y < 0 ? mix(view.horizon, view.ground, sat(-d.y * 3)) : sky;
    float glare = 1 - sat(dot(d, view.sun));
    if (view.mode == 8) {
        float stars = noise(d.x * 800, d.y * 800);
        return add(sky, scale(vec(176, 214, 215), sat((stars - 0.93f) * 14) * lift));
    }
    V3 tint = view.mode == 2 ? vec(255, 172, 83) : vec(211, 226, 255);
    if (view.stars >= 0)
        tint = view.solar;
    if (view.stars > 0 && d.y > 0.01f) {
        float a = 184 / (1 + d.y);
        float sparkle = noise(a * d.x, a * d.z);
        sky = add(sky, scale(vec(162, 204, 255), view.stars * lift * sat((sparkle - 0.91f) * 13)));
    }
    float glow = 0.27f / (1 + glare * 14) + 0.65f / (1 + glare * 450) + 1.65f / (1 + glare * 1800);
    sky = add(sky, scale(tint, glow * (1 - view.overcast)));
    if (d.y > 0.01f) {
        float span = 1 / (0.18f + d.y);
        float u = d.x * span * 2.8f + view.time * view.wind * 0.009f, v = d.z * span * 4;
        float low = noise(u, v);
        float cloud = 0.64f * low + 0.25f * noise(2.7f * u, 2.7f * v) + 0.11f * noise(6 * u, 6 * v);
        float a = sat((cloud - 0.51f + 0.28f * view.overcast) * 4) * sat(lift * 3);
        V3 base = mix(view.horizon, view.top, 0.25f);
        V3 cloud_color =
            add(scale(base, 1.32f - cloud * 0.65f), scale(tint, glow * 0.7f * (1 - view.overcast)));
        sky = mix(sky, cloud_color, a * 0.84f);
    }
    float disc = sat((0.00049f - glare) * 15000) * (1 - view.overcast);
    V3 source = view.stars < 0 ? vec(320, 316, 290) : scale(tint, 2.8f);
    return add(sky, scale(source, disc));
}

void port_precipitation(void) {
    bool snow = view.mode == 6;
    if (!snow && view.mode != 4 && view.mode != 5)
        return;
    int w = screen.width, h = screen.height;
    int count = w * h / (snow ? 420 : view.mode == 4 ? 330 : 185);
    for (int i = 0; i < count; ++i) {
        float depth = grid(i, 3);
        float speed = snow ? 0.18f : 1.87f;
        float x = grid(i, 0) + view.wind * view.time * 0.009f * (0.5f + depth);
        if (snow)
            x += sinf(2 * view.time + i) * 0.017f;
        float y = grid(i, 2) + speed * view.time * (0.63f + depth);
        int px = (x - floorf(x)) * w, py = (y - floorf(y)) * h;
        int len = snow ? 1 + (int)(depth * 2.8f) : h * (4 + depth * 10) / 540;
        for (int j = 0; j < len; ++j) {
            int u = px - (snow ? 0 : (int)(view.wind * j * 0.026f)), v = py - j;
            if ((unsigned)u >= (unsigned)w || (unsigned)v >= (unsigned)h)
                continue;
            uint32_t* p = screen.pixels + v * w + u;
            *p = blend(*p, 0xe5f8ff, snow ? 185 : 66);
            if (snow && len > 1 && u + 1 < w)
                p[1] = blend(p[1], 0xe5f8ff, 128);
        }
    }
}

int32_t tenon_environment_begin(int64_t frame, int32_t active, double time, double speed,
                                double rain, double cloud, double flash, double density,
                                double start) {
    if (frame != 1)
        return 0;
    view.fog = active ? density : view.mode == 8 ? 0.034f : 0.0f;
    view.fog_start = start;
    view.flash = flash;
    view.stars = -1;
    view.daylight = 1;
    view.solar = vec(0, 0, 0);
    view.overcast = active ? sat((cloud - 0.55f) * 2.2f) : 0;
    if (view.mode == 8)
        view.horizon = vec(41, 93, 112);
    view.sun = view.lights && !view.light[0].kind ? scale(view.light[0].d, -1)
                                                  : unit(vec(0.3f, 0.4f, -0.86f));
    return 1;
}

int32_t tenon_environment_cycle(int64_t frame, double stars, double fill, double r, double g,
                                double b) {
    if (frame != 1 || !(stars >= 0 && stars <= 1 && fill >= 0 && fill <= 1 && r >= 0 && r <= 5 &&
                        g >= 0 && g <= 5 && b >= 0 && b <= 5))
        return 0;
    view.stars = stars;
    view.solar = scale(vec(sqrtf(r), sqrtf(g), sqrtf(b)), 255);
    view.daylight = sqrtf(fill);
    return 1;
}
