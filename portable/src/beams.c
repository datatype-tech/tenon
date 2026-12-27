#include "draw.h"
#include "environment.h"
#include "shaft.h"
#include "workers.h"

int32_t tenon_environment_scatter(int64_t id, int32_t slot, double gain) {
    if (id != 1 || slot < 0 || slot >= view.lights || !(gain >= 0 && gain <= 64))
        return 0;
    Lamp* lamp = view.light + slot;
    if (lamp->kind != 1 &&
        !(lamp->kind == 2 && lamp->outer > 0 && lamp->inner > lamp->outer))
        return 0;
    if (lamp->scatter == 0 && gain > 0)
        view.beams++;
    if (lamp->scatter > 0 && gain == 0)
        view.beams--;
    lamp->scatter = (float)gain;
    return 1;
}

static float beam(const Lamp* lamp, V3 eye, V3 ray, float far_z) {
    V3 m = sub(eye, lamp->p);
    double q = dot(m, m), b = dot(m, ray), v = dot(ray, lamp->d), h = dot(m, lamp->d);
    double outer = lamp->kind == 2 ? lamp->outer : 0;
    Shaft s;
    const int steps = 4;
    if (!tenon_beam_clip(&s, b, q, h, v, lamp->range2, outer, lamp->spread, port_near, far_z,
                         steps))
        return 0;
    double sum = 0;
    for (int i = 0; i < steps; ++i) {
        double at, distance;
        sum += tenon_beam_sample(&s, i, b, q, h, v, lamp->range2, lamp->inner, outer, view.fog,
                                 view.fog_start, &at, &distance);
    }
    return (float)(lamp->scatter * sum);
}

static float add_light(float srgb, float intensity) {
    float c = srgb / 255;
    return 255 * sqrtf(c * c + (1 - c * c) * (intensity / (0.81f + intensity)));
}

static void row(void* data, int y) {
    int w = screen.width;
    float dy = (0.5f * screen.height - y - 0.5f) / view.focal;
    for (int x = 0; x < w; ++x) {
        int p = y * w + x;
        float dx = (x + 0.5f - 0.5f * w) / view.focal;
        V3 offset = add(scale(view.right, dx), scale(view.up, dy));
        V3 ray = view.ortho ? view.forward : unit(add(view.forward, offset));
        V3 origin = view.ortho ? add(view.eye, offset) : view.eye;
        float depth = screen.depth[p] * dot(ray, view.forward);
        float far_z = depth > 0.0001f ? 1 / depth : 10000;
        V3 sum = {0};
        for (int i = 0; i < view.lights; ++i) {
            const Lamp* a = view.light + i;
            if (a->scatter > 0)
                sum = add(sum, scale(a->energy, beam(a, origin, ray, far_z)));
        }
        if (sum.x + sum.y + sum.z <= 0)
            continue;
        V3 c = rgb(screen.pixels[p]);
        screen.pixels[p] = color(vec(add_light(c.x, sum.x), add_light(c.y, sum.y),
                                     add_light(c.z, sum.z)));
    }
}

void port_draw_beams(void) {
    if (view.beams && view.fog > 0 && tenon_port_option(EFFECTS) == 2)
        port_parallel(screen.height, row, NULL);
}
