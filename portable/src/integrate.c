#include "trace.h"
#include "temporal.h"

bool trace_spread(int mode) {
    if (mode < 2 || trace_quality != 2)
        return false;
    if (view.dome.image.width || view.baked.layout.width)
        return true;
    for (int i = 0; i < view.materials; ++i) {
        const Paint* p = &view.paint[i];
        if (p->transmit == 0 && p->rough >= .08f &&
            ((p->texture && p->texture[1].width) || p->rough < (p->metal > .2f ? .75f : .48f)))
            return true;
    }
    for (int i = 0; i < view.lights; i++)
        if (view.light[i].kind == 3 || view.light[i].spread > 0)
            return true;
    return false;
}

/** Jitter the primary ray before visibility so silhouettes, highlights
 * and masked foliage all participate in the selected AA mode. */
V3 trace_integrate(int x, int y, int frame, int tracking, int mode, float* depth, uint32_t* guide,
                   V3* offset) {
    static const float taps[8][2] = {{.375f, .125f}, {.625f, .875f}, {.125f, .625f}, {.875f, .375f},
                                     {.25f, .375f},  {.75f, .625f},  {.625f, .25f},  {.375f, .75f}};
    if (mode < 2)
        return trace_pixel(x + .5f, y + .5f, -1, depth, NULL, NULL);
    if (mode == 2 && !guide) {
        int tap = (frame + tracking) % 8;
        bool center = tracking && previous_view.fixed;
        float dx = center ? .5f : taps[tap][0], dy = center ? .5f : taps[tap][1];
        V3 c = trace_pixel(x + dx, y + dy, tap, depth, NULL, offset);
        return vec(fabsf(c.x), fabsf(c.y), fabsf(c.z));
    }
    int n = mode == 2 ? 1 : mode == 3 ? 2 : 4;
    V3 sum = black(), reference = black();
    float group = 0;
    bool valid = true;
    *depth = 0;
    for (int i = 0; i < n; i++) {
        float d;
        LightingDelta delta;
        int tap = mode == 2 ? (frame + tracking) % 8 : i;
        bool center = tracking && previous_view.fixed;
        float dx = center ? .5f : taps[tap][0], dy = center ? .5f : taps[tap][1];
        V3 c = trace_pixel(x + dx, y + dy, tap, &d, guide ? &delta : NULL, offset);
        sum = add(sum, multiply(c, c));
        *depth += d / n;
        if (guide) {
            V3 ref = add(c, delta.amount);
            reference = add(reference, multiply(ref, ref));
            group += 128 + delta.gloss;
            valid = valid && delta.valid;
        }
    }
    if (guide) {
        reference = scale(reference, 1.f / n);
        group /= n;
        if (mode == 2 && frame) {
            V3 old = rgb(*guide);
            float a = fmaxf(.125f, 1.f / (frame + 1));
            reference = mix(multiply(old, old), reference, a);
            group = (*guide >> 24) * (1 - a) + group * a;
            valid = valid && *guide;
        }
        V3 ref = vec(sqrtf(reference.x), sqrtf(reference.y), sqrtf(reference.z));
        *guide = valid ? pack_reference(ref, group) : 0;
    }
    return vec(sqrtf(sum.x / n), sqrtf(sum.y / n), sqrtf(sum.z / n));
}

/** Static silhouettes straddle different depths. Integrate the subpixel
 * light as for SSAA. Only moving reprojection rejects depth jumps. */
V3 trace_accumulate(uint32_t pixel, float z, int frame, V3 sample, float* depth) {
    float a = fmaxf(.125f, 1.f / (frame + 1));
    V3 old = rgb(pixel);
    V3 mean = mix(multiply(old, old), multiply(sample, sample), a);
    *depth = z * (1 - a) + *depth * a;
    return vec(sqrtf(mean.x), sqrtf(mean.y), sqrtf(mean.z));
}
