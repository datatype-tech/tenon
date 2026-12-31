#define _POSIX_C_SOURCE 200809L
#include "compute_fixture.h"
#include "render/vulkan/display.h"
#include "render/vulkan/present.h"
#include "rays.h"
#include "render.h"
#include "screen.h"
#include "platform.h"
#include "filmic.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define REQUIRE(x)                                                                                 \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "%d: %s\n", __LINE__, #x);                                             \
            return false;                                                                          \
        }                                                                                          \
    } while (0)
enum { W = 257, H = 131, N = W * H };
static int errors, peak;

static int encode(double x, int tone) {
    x = fmax(x, 0);
    if (tone == 1)
        x = x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14);
    if (tone == 2)
        x = x / (1 + x);
    if (x >= 1)
        return 255;
    return (int)((x <= .0031308 ? 12.92 * x : 1.055 * pow(x, 1.0 / 2.4) - .055) * 255 + .5);
}

static bool compare(Frame* f, int tone, double gain) {
    const Vec4* linear = rt_resolved(f);
    REQUIRE(linear);
    for (size_t i = 0; i < N; ++i) {
        double a = gain * linear[i].x, b = gain * linear[i].y, c = gain * linear[i].z;
        if (tone == 3)
            tenon_filmic(&a, &b, &c);
        int out[] = {encode(a, tone), encode(b, tone), encode(c, tone)};
        for (int k = 0; k < 3; ++k) {
            int error = abs(out[k] - f->display[3 * i + k]);
            errors += error > 0;
            if (error > peak)
                peak = error;
            REQUIRE(error <= 1);
        }
    }
    return true;
}

/** Sampling the retained image must keep the full RGB data available for
 * presentation, screenshots and redraws, without allocating a duplicate. */
static bool sample_output(Gpu* g, Surface* source) {
    REQUIRE(surface_staging(&g->d, source, 4, VK_BUFFER_USAGE_TRANSFER_DST_BIT));
    REQUIRE(commands_begin(g) && surface_read(g, source));
    const VkDeviceSize bytes = g->d.surface_bytes;
    uint8_t data[N * 4];
    memcpy(data, source->staging.mapped, sizeof(data));
    REQUIRE(commands_begin(g));
    REQUIRE(!display_sampled(g, (VkExtent3D){W + 1, H, 1}));
    REQUIRE(display_sampled(g, source->extent) == source);
    surface_blit_sampled(g, source);
    REQUIRE(surface_read(g, source));
    REQUIRE(!memcmp(data, source->staging.mapped, sizeof(data)));
    REQUIRE(bytes == g->d.surface_bytes);
    return true;
}

bool check_hud(int64_t id);
#ifdef TONEMAP_WINDOW
bool check_hud_window(int64_t id, const char* title);
bool check_window(int64_t id, const char* title);
#endif

static bool exercise(int64_t id, Test* test, int i, const char* window) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    Reconstruction* r = g->guides;
    f->completed = f->display_ready = false;
    f->pixel_count = N;
    int tone = i % 4;
    double ev = i < 4 ? 0 : i < 8 ? -3.5 : 4.25;
    gpu_time_event(g, 1, i, stdout);
    REQUIRE(tenon_rays_device_target(id, W, H, ev, tone));
    REQUIRE(f->device_output && !f->resolved && !tenon_rays_output(id, 0, 0, 0, 0));
    Surface* hdr = &r->images[OUTPUT_HDR];
    REQUIRE(commands_begin(g));
    surface_target(g, hdr);
    bool fault = i == 7;
    dispatch(g, test, (W + 7) / 8, (H + 7) / 8 + fault);
    REQUIRE(reconstruction_end(g, r, f) != fault);
    REQUIRE(tenon_rays_finish(id, 1) != fault);
    ToneMap* t = r->display;
    if (fault) {
        REQUIRE(!f->resolved_written && !t->ready);
        return true;
    }
    REQUIRE(t->ready && !t->rgba_read && !t->linear_read && !g->profile.output_bytes);
    REQUIRE(display_matches(f, ev, tone) && !display_matches(f, ev + 1, tone));
    REQUIRE(i || (!hdr->staging.mapped && !t->rgba.staging.mapped));
#ifdef TONEMAP_WINDOW
    if (window && !i)
        REQUIRE(check_window(id, window));
#endif
    REQUIRE(!g->profile.output_bytes && !t->linear_read && !t->rgba_read);
    if (i == 2)
        REQUIRE(!setenv("TENON_DLSS_CPU_HUD", "1", 1));
    REQUIRE(tenon_screen_begin(id, W, H, 0, ev, tone) == 2 && f->display_ready);
    if (i == 2) {
        REQUIRE(!t->layers.recording && t->rgba_read);
        REQUIRE(!unsetenv("TENON_DLSS_CPU_HUD"));
    } else if (window) {
        REQUIRE(t->layers.recording && !t->rgba_read);
#ifdef TONEMAP_WINDOW
        if (!i)
            REQUIRE(check_hud_window(id, window));
#endif
        REQUIRE(!g->profile.output_bytes && !t->rgba_read);
        REQUIRE(tenon_screen_get(id, 0) >= 0 && !t->layers.recording);
    }
    REQUIRE(!t->linear_read && t->rgba_read);
    REQUIRE(!g->profile.pool || g->profile.output_bytes == N * 4);
    REQUIRE(tenon_platform_present_device(id, ev, tone) == 2);
    REQUIRE(tenon_rt_sample(id, W - 1, 0, 0, 0) == 3.75);
    REQUIRE(tenon_rays_read(id, W - 1, 0, 2) == 3.75);
    REQUIRE(t->linear_read && compare(f, tone, exp2(ev)));
    REQUIRE(!g->profile.pool ||
            (g->profile.output_bytes == N * 20 && g->profile.count[TIME_DOWNLOAD] == 2 &&
             g->profile.count[TIME_TONE] == 1));
    REQUIRE(i || sample_output(g, hud_result(t)));
    if (i == 1 || i == 9)
        REQUIRE(check_hud(id));
    gpu_time_event(g, 3, i, stdout);
    REQUIRE(tenon_screen_put(id, 0, 123) && tenon_screen_get(id, 0) == 123);
    REQUIRE(tenon_screen_begin(id, W, H, 0, ev, tone) == 2 && tenon_screen_get(id, 0) == 123);
    return true;
}

int main(int argc, char** argv) {
    const char* window = argc > 2 ? "Tenon device tone mapping" : NULL;
    if (window && !tenon_platform_vulkan(W, H, window, 0))
        return 77;
    int64_t id = tenon_rt_create(argc > 1 ? atoi(argv[1]) : 3, -1);
    if (id <= 0)
        return id ? 1 : 77;
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    VkDeviceSize original = g->d.surface_bytes;
    Reconstruction r = {0};
    Test test = {0};
    g->d.dlss = NGX_SR;
    bool ok = reconstruction_size(g, &r, W, H, W, H) &&
              prepare(g->d.device, &test, r.images, r.count, OUTPUT_HDR);
    for (int i = 0; ok && i < 12; ++i)
        ok = exercise(id, &test, i, window);
    f->completed = false;
    setenv("TENON_DLSS_CPU_DISPLAY", "1", 1);
    ok = ok && tenon_rays_device_target(id, W, H, 0, 0) && !f->device_output && f->resolved;
    release(g->d.device, &test);
    reconstruction_free(g, &r);
    ok = ok && g->d.surface_bytes == original;
    g->d.dlss = 0;
    tenon_rt_destroy(id);
    if (window)
        tenon_platform_close();
    printf("\n%d channel differences in %d values, maximum %d\n", errors, N * 3 * 11, peak);
    return ok ? 0 : 1;
}
