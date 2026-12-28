#include "trace.h"

bool trace_spread(int mode) {
    if (mode < 2 || trace_quality != 2)
        return false;
    if (view.dome.image.width || view.baked.layout.width)
        return true;
    for (int i = 0; i < view.lights; i++)
        if (view.light[i].kind == 3 || view.light[i].spread > 0)
            return true;
    return false;
}

// Jitter the primary ray before visibility so silhouettes, highlights
// and masked foliage all participate in the selected AA mode.
V3 trace_integrate(int x, int y, int frame, int tracking, int mode, float* depth,
                   uint32_t* shadow) {
    static const float taps[8][2] = {{.375f, .125f}, {.625f, .875f}, {.125f, .625f}, {.875f, .375f},
                                     {.25f, .375f},  {.75f, .625f},  {.625f, .25f},  {.375f, .75f}};
    if (mode < 2)
        return trace_pixel(x + .5f, y + .5f, -1, depth, NULL);
    int n = mode == 2 ? 1 : mode == 3 ? 2 : 4;
    V3 sum = black(), loss = black();
    bool valid = true;
    *depth = 0;
    for (int i = 0; i < n; i++) {
        float d;
        ShadowLoss delta;
        int tap = mode == 2 ? (frame + tracking) % 8 : i;
        V3 c = trace_pixel(x + taps[tap][0], y + taps[tap][1], tap, &d, shadow ? &delta : NULL);
        sum = add(sum, multiply(c, c));
        *depth += d / n;
        if (shadow) {
            loss = add(loss, delta.amount);
            valid = valid && delta.valid;
        }
    }
    if (shadow) {
        loss = scale(loss, 1.f / n);
        if (mode == 2 && frame) {
            loss = mix(rgb(*shadow), loss, fmaxf(.125f, 1.f / (frame + 1)));
            valid = valid && *shadow;
        }
        *shadow = valid ? color(add(loss, vec(.5f, .5f, .5f))) : 0;
    }
    return vec(sqrtf(sum.x / n), sqrtf(sum.y / n), sqrtf(sum.z / n));
}
