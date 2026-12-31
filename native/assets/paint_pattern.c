#include "paint.h"
#include <math.h>

static float mix(float a, float b, float t) {
    return a + t * (b - a);
}

/** Wrap the lattice to give integer-frequency fields a seamless edge on a repeating map. */
static float lattice(int x, int y, int period, unsigned seed) {
    unsigned i = (unsigned)((x % period + period) % period);
    unsigned j = (unsigned)((y % period + period) % period);
    uint32_t n = i * 0x8da6b343u ^ j * 0xd8163841u ^ seed;
    n ^= n >> 16;
    n *= 0x7feb352du;
    n ^= n >> 15;
    n *= 0x846ca68bu;
    n ^= n >> 16;
    return (float)(n >> 8) / 16777216.0f;
}

static float noise(int i, int j, float x, float y, int period) {
    float s = x * x * (3 - 2 * x), t = y * y * (3 - 2 * y);
    float a = mix(lattice(i, j, period, 19), lattice(i + 1, j, period, 19), s);
    float b = mix(lattice(i, j + 1, period, 19), lattice(i + 1, j + 1, period, 19), s);
    return mix(a, b, t);
}

static float cells(int i, int j, float x, float y, int period) {
    float d = 1;
    for (int a = -1; a <= 1; ++a) {
        for (int b = -1; b <= 1; ++b) {
            float dx = a + lattice(i + a, j + b, period, 7) - x;
            float dy = b + lattice(i + a, j + b, period, 29) - y;
            d = fminf(d, dx * dx + dy * dy);
        }
    }
    return sqrtf(d);
}

PaintValue paint_pattern(PaintOp op, PaintValue uv, float scale) {
    float u = uv.r * scale, v = uv.g * scale;
    int i = (int)floorf(u), j = (int)floorf(v);
    float x = u - i, y = v - j;
    float n;
    switch (op) {
    case P_CHECKER:
        n = (float)((i ^ j) & 1);
        break;
    case P_CELLS:
        n = cells(i, j, x, y, (int)scale);
        break;
    case P_NOISE:
        n = noise(i, j, x, y, (int)scale);
        break;
    case P_WAVE:
        n = 0.5f + 0.5f * sinf(6.28318531f * x);
        break;
    default:
        x -= 0.5f;
        y -= 0.5f;
        n = fminf(1, 2 * sqrtf(x * x + y * y));
    }
    return (PaintValue){n, n, n};
}

static PaintValue texel(const PaintPlan* plan, const PaintImage* image, PaintOp op, int i, int j) {
    int w = (int)image->width, h = (int)image->height;
    int x = (i + w) % w, y = (j + h) % h;
    uint32_t p = image->pixels[y * w + x];
    if (op == P_MASK) {
        float alpha = (p >> 24) / 255.0f;
        return (PaintValue){alpha, alpha, alpha};
    }
    unsigned r = p & 255, g = (p >> 8) & 255, b = (p >> 16) & 255;
    if (op == P_PACKED)
        return (PaintValue){r / 255.0f, g / 255.0f, b / 255.0f};
    return (PaintValue){plan->linear[r], plan->linear[g], plan->linear[b]};
}

static PaintValue lerp(PaintValue a, PaintValue b, float t) {
    return (PaintValue){mix(a.r, b.r, t), mix(a.g, b.g, t), mix(a.b, b.b, t)};
}

PaintValue paint_sample(const PaintPlan* plan, PaintOp op, PaintValue uv) {
    const PaintImage* image = plan->inputs + (op == P_PACKED ? 1 : op == P_EMISSIVE ? 2 : 0);
    float u = (uv.r - floorf(uv.r)) * image->width - 0.5f;
    float v = (uv.g - floorf(uv.g)) * image->height - 0.5f;
    int i = (int)floorf(u), j = (int)floorf(v);
    PaintValue a = texel(plan, image, op, i, j), b = texel(plan, image, op, i + 1, j);
    PaintValue c = texel(plan, image, op, i, j + 1), d = texel(plan, image, op, i + 1, j + 1);
    return lerp(lerp(a, b, u - i), lerp(c, d, u - i), v - j);
}
