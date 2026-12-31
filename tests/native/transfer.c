#include "compute_fixture.h"
#include <math.h>

static bool check(Gpu* g, Frame* f, Reconstruction* r, Test* t, int step) {
    f->scene.current.origin.w = step % 2;
    f->resolved_written = 0;
    if (!buffer_create(&g->d, &g->filtered, 15 * (4 + GUIDE_FLOATS) * sizeof(float), VK_BUFFER_USAGE_TRANSFER_SRC_BIT, true))
        return false;
    f->guides_changed = true;
    Vec4* guides = (Vec4*)g->filtered.mapped + 15;
    for (int i = 0; i < 15; i++) {
        f->pixels[i].color_depth = (Vec4){i + 1.25f + step, 0, 0, i};
        guides[i].y = i + 1.5f;
        guides[i + 15].z = i - 2.25f;
        f->pixels[i].normal_roughness.w = .25f * step;
        f->pixels[i].albedo_distance.w = i + step;
        f->pixels[i].motion_id = (Vec4){-i * 0.5f, step - i, 17, 0};
    }
    if (!buffer_sync(&g->d, &g->filtered, false) || !commands_begin(g))
        return false;
    const Tile tile = {0, 0, 5, 3};
    surface_guides(g, tile, tile, 0);
    r->ready = commands_submit(g);
    if (!reconstruction_begin(g, r, f))
        return false;
    dispatch(g, t, 10, 6);
    if (!reconstruction_end(g, r, f) || f->resolved_written != 60)
        return false;
    for (int y = 0; y < 6; y++) {
        for (int x = 0; x < 10; x++) {
            int i = x / 2 + y / 2 * 5;
            Vec4 v = f->resolved[x + y * 10];
            if (x % 2) {
                if (v.x != i + 1.5f || v.y != i - 2.25f || v.z != .25f * step || v.w != i + step)
                    return false;
                continue;
            }
            float z = i < 1 || i >= 11 ? 1 : (i - 1) * 0.1f * (step % 2 ? 1 : 11.0f / i);
            if (v.x != i + 1.25f + step || fabsf(v.y - z) > 1e-6f || v.z != -i * 0.5f ||
                v.w != step - i)
                return false;
        }
    }
    return true;
}

int main(void) {
    int status = 0;
    Gpu* g = gpu_create(-1, false, true, false, &status);
    if (!g)
        return status < 0 ? 1 : 77;
    VkDevice d = g->d.device;
    Pixel film[15] = {0};
    Vec4 output[60] = {0};
    Frame frame = {.pixels = film,
                   .pixel_count = 15,
                   .scene = {.width = 5, .height = 3},
                   .resolved = output,
                   .resolved_count = 60,
                   .resolved_width = 10,
                   .resolved_height = 6};
    frame.scene.current.lens = (Vec4){0, 0, 1, 11};
    Reconstruction r = {0};
    Test t = {0};
    bool success = reconstruction_create(g, &r, &frame) && r.count == IMAGE_COUNT && !g->guides;
    success = success && g->d.surface_bytes >= 60 * sizeof(Vec4);
    reconstruction_free(g, &r);
    success = success && g->d.surface_bytes == 0;
    g->d.dlss = NGX_RR;
    success = success && reconstruction_create(g, &r, &frame) && r.count == GUIDE_COUNT &&
              g->guides == &r && !reconstruction_begin(g, &r, &frame) && prepare(d, &t, r.images, GUIDE_COUNT, OUTPUT_HDR);
    for (int i = 0; i < 4 && success; i++)
        success = check(g, &frame, &r, &t, i);
    release(d, &t);
    reconstruction_free(g, &r);
    success = success && !g->guides && !r.count && !g->d.surface_bytes;
    gpu_destroy(g);
    return success ? 0 : 1;
}
