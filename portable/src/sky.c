#include "draw.h"
#include "panorama.h"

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
    if (view.stars >= 0) tint = view.solar;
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

// Compute procedural clouds in a smaller grid, interpolate directly into
// the destination. Depth starts at zero (far), increasing towards the eye.
void port_draw_sky(void) {
    int w = screen.width, h = screen.height;
    memset(screen.depth, 0, w * h * sizeof(float));
    const int step = 3;
    V3 row[2][1282];
    for (int y = 0; y < h + step; y += step) {
        V3* cur = row[(y / step) % 2];
        V3* prev = row[1 - (y / step) % 2];
        V3 base = add(view.forward, scale(view.up, (0.5f * h - y) / view.focal));
        for (int x = 0; x < w + step; x += step) {
            V3 dir = view.ortho ? view.forward
                                : unit(add(base, scale(view.right, (x - 0.5f * w) / view.focal)));
            cur[x / step] = add(port_background(dir), scale(vec(51, 77, 112), view.flash));
        }
        if (!y)
            continue;
        for (int j = y - step; j < low(y, h); ++j) {
            float a = (j - y + step) / (float)step;
            V3 start = mix(prev[0], cur[0], a);
            for (int x = 0; x < w; x += step) {
                int i = x / step + 1;
                V3 end = mix(prev[i], cur[i], a);
                for (int k = 0; k < step && x + k < w; k++)
                    screen.pixels[j * w + x + k] = color(mix(start, end, k / (float)step));
                start = end;
            }
        }
    }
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
