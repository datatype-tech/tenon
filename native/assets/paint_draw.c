#include "paint_runtime.h"
#include <math.h>

typedef struct {
    int color, metallic, roughness, emission, height, occlusion, opacity;
} Outputs;

static uint32_t byte(float x) {
    return x <= 0 ? 0 : x >= 1 ? 255 : (uint32_t)(x * 255.0f + 0.5f);
}

static uint32_t channel(float x) {
    if (x <= 0)
        return 0;
    return byte(x <= 0.0031308f ? x * 12.92f : 1.055f * powf(x, 1 / 2.4f) - 0.055f);
}

static uint32_t srgb(PaintValue rgb, float opacity) {
    return channel(rgb.r) | channel(rgb.g) << 8 | channel(rgb.b) << 16 | byte(opacity) << 24;
}

/** Central differences on a repeating height field. Unit height spans 0.025 UV units. */
static void normals(uint32_t* target, const float* field, int size) {
    float ratio = size * 0.0125f;
    for (int y = 0; y < size; ++y) {
        for (int x = 0; x < size; ++x) {
            int i = y * size + x;
            float a = field[x ? i - 1 : i + size - 1] - field[x + 1 < size ? i + 1 : i - size + 1];
            float b = field[(y ? y - 1 : size - 1) * size + x] - field[(y + 1) % size * size + x];
            float n = 0.5f / sqrtf(1 + ratio * ratio * (a * a + b * b));
            target[i] = byte(0.5f + a * ratio * n) | byte(0.5f + b * ratio * n) << 8 |
                        byte(0.5f + n) << 16 | 0xff000000u;
        }
    }
}

void paint_draw(PaintPlan* plan, const int* links, uint32_t** maps, float* field, int size) {
    Outputs out = {links[0], links[1], links[2], links[3], links[4], links[5], links[6]};
    PaintValue r[PAINT_LIMIT + 1] = {{1, 1, 1}};
    paint_fold(plan, r);
    bool sample_base = maps[0] && plan->inputs[0].width && (!out.color || !out.opacity);
    bool sample_pbr = maps[1] && plan->inputs[1].width && (!out.metallic || !out.roughness);
    int side = plan->count || sample_base || sample_pbr ? size : 1;
    for (int y = 0; y < side; ++y) {
        for (int x = 0; x < side; ++x) {
            int i = y * size + x;
            PaintValue uv = {(x + 0.5f) / size, (y + 0.5f) / size, 0};
            paint_pixel(plan, r, uv.r, uv.g);
            if (maps[0]) {
                bool src = plan->inputs[0].width > 0;
                PaintValue base =
                    !out.color && src ? paint_sample(plan, P_ALBEDO, uv) : r[out.color];
                float alpha =
                    !out.opacity && src ? paint_sample(plan, P_MASK, uv).r : r[out.opacity].r;
                maps[0][i] = srgb(base, alpha);
            }
            if (maps[1]) {
                PaintValue p = r[0];
                if ((!out.roughness || !out.metallic) && plan->inputs[1].width)
                    p = paint_sample(plan, P_PACKED, uv);
                float rough = out.roughness ? r[out.roughness].r : p.g;
                float metal = out.metallic ? r[out.metallic].r : p.b;
                maps[1][i] = 0xff0000ffu | byte(rough) << 8 | byte(metal) << 16;
            }
            if (maps[2])
                maps[2][i] = srgb(r[out.emission], 1);
            if (field)
                field[i] = fminf(1, fmaxf(0, r[out.height].r));
            if (maps[4])
                maps[4][i] = 0xff000000u | byte(r[out.occlusion].r) * 0x10101u;
        }
    }
    if (field)
        normals(maps[3], field, side);
    if (side == 1) {
        for (int m = 0; m < MAP_COUNT; ++m)
            if (maps[m])
                for (int i = 1; i < size * size; ++i)
                    maps[m][i] = maps[m][0];
    }
}
