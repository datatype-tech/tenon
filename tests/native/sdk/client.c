#define _POSIX_C_SOURCE 200809L
#include "render/vulkan/ngx.h"
#include "dlss.h"
#include "render.h"
#include <stdlib.h>
#include <string.h>

#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "Failed at line %d: %s\n", __LINE__, #expr);                           \
            return false;                                                                          \
        }                                                                                          \
    } while (0)

/** Loading is opt-in and exclusive even for a module that has not yet opened its session. */
static bool discovery(Device* d, const char* library) {
    Device second = {0};
    CHECK(!setenv("TENON_NGX_MODULE_PATH", "local.so", 1));
    CHECK(tenon_dlss_provider() == 3 && !tenon_dlss_compiled() && !ngx_module_acquire(d));
    CHECK(!setenv("TENON_NGX_MODULE_PATH", "/", 1) && !tenon_dlss_compiled());
    CHECK(!setenv("TENON_NGX_MODULE_PATH", "/proc/self/exe", 1));
    CHECK(!ngx_module_acquire(d));
    CHECK(!setenv("TENON_NGX_MODULE_PATH", library, 1) && tenon_dlss_compiled());
    CHECK(tenon_dlss_provider() == 2);
    CHECK(!setenv("TENON_PROBE_BAD_ABI", "1", 1) && !ngx_module_acquire(d));
    CHECK(!unsetenv("TENON_PROBE_BAD_ABI"));
    CHECK(ngx_module_acquire(d) && !ngx_module_acquire(&second));
    ngx_module_unload(d);
    CHECK(ngx_module_acquire(d));
    const char* names[MAX_REQUIRED_EXTENSIONS] = {"VK_KHR_swapchain"};
    uint32_t count = 1;
    NgxNames storage;
    CHECK(!setenv("TENON_PROBE_EXTENSIONS", "1", 1));
    CHECK(!ngx_extensions(d, d->gpu, names, &count, storage) && count == 1);
    CHECK(!setenv("TENON_PROBE_EXTENSIONS", "2", 1));
    CHECK(!ngx_extensions(d, d->gpu, names, &count, storage) && count == 1);
    CHECK(!unsetenv("TENON_PROBE_EXTENSIONS"));
    CHECK(ngx_extensions(d, d->gpu, names, &count, storage));
    CHECK(count == 2 && !strcmp(names[1], "VK_KHR_synchronization2"));
    return true;
}

static uint8_t image[32 * 32 * 3];
static unsigned refreshes;
static const char* archive;

static bool refresh(bool final) {
    ++refreshes;
    return !final && image[0] == 53 && image[1] == 100 && image[2] == 229;
}

/** Upload the trace kernel's actual planar layout, including the particle bias mask. */
static bool draw(int64_t id, unsigned step) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    Vec4* color = g->filtered.mapped;
    Vec4* guides = color + 256;
    for (unsigned i = 0; i < 256; ++i) {
        color[i].x = step + .25f;
        guides[i].y = 4.5f;
        guides[i + 256].z = -9;
        guides[i + 512].w = .75f;
    }
    float* motion = (float*)(guides + 768);
    motion[0] = -2;
    motion[1] = 6;
    motion[512] = .5f;
    motion[768] = 8;
    CHECK(buffer_sync(&g->d, &g->filtered, false) && commands_begin(g));
    const Tile tile = {0, 0, 16, 16};
    surface_guides(g, tile, tile, f->scene.options);
    CHECK(commands_submit(g));
    g->guides->ready = true;
    f->completed = false;
    f->resolved_written = 0;
    CHECK(tenon_dlss_evaluate(id, .020, 0) && f->resolved_written == 1024);
    Vec4 a = f->resolved[0], b = f->resolved[1];
    CHECK(a.x == step + .25f && a.y == .5f && a.z == -2 && a.w == 6);
    CHECK(b.x == 4.5f && b.y == -9 && b.z == .75f && b.w == 8);
    memset(f->display, 100, f->display_count * 3);
    generation_background(f);
    uint8_t* mask = generation_coverage(f);
    CHECK(mask && !*mask);
    *mask = 229;
    f->display[0] = 53;
    f->display[1] = 73;
    bool shown = false;
    refreshes = 0;
    CHECK(tenon_rt_interpolation(id, step != 3));
    if (archive) {
        char target[4096];
        int length = snprintf(target, sizeof(target), "%s/frame_%06u.png", archive, step - 1);
        CHECK(length > 0 && (size_t)length < sizeof(target));
        f->completed = true;
        CHECK(!tenon_rt_save_generated(id, NULL));
        CHECK(!tenon_rt_save_generated(id, "invalid.pfm"));
        CHECK(tenon_rt_save_generated(id, target));
    }
    CHECK(generation_present(f, image, refresh, &shown) && !shown);
    CHECK(generation_present(f, image, refresh, &shown) && !shown);
    CHECK(!tenon_rt_save_generated(id, "late.png"));
    CHECK(refreshes == ((step == 2 || step == 5) ? 5u : 0u));
    return true;
}

static bool test(int64_t id, const char* library) {
    Frame* f = rt_frame(id);
    Gpu* g = f->gpu;
    g->d.dlss = NGX_RR | NGX_FG;
    CHECK(discovery(&g->d, library));
    CHECK(!setenv("TENON_DLSS_UI_ALPHA", "1", 1) && ngx_open(g));
    g->ngx->model = 'E';
    CHECK(ngx_configure(g, 1, 6, 0, 32, 32, 0, 0));
    CHECK(generation_needs_alpha(g) && reconstruction_particles(g, g->guides));
    f->scene.current = (Camera){.origin = {1, 2, 3, 0},
                                .right = {0, 0, -2, 0},
                                .up = {0, 1, 0, 0},
                                .forward = {1, 0, 0, 0},
                                .lens = {0, 0, 1, 11}};
    f->scene.options = FILM_GUIDES | FILM_PARTICLE_BIAS;
    f->scene.jitter = (Vec4){.25f, -.25f, 0, 0};
    f->scene.width = f->scene.height = 16;
    f->pixel_count = 256;
    f->resolved_width = f->resolved_height = 32;
    f->resolved_count = f->display_count = 1024;
    f->display = calloc(f->display_count, 3);
    f->resolved = calloc(f->resolved_count, sizeof(Vec4));
    CHECK(f->display && f->resolved);
    size_t bytes = f->pixel_count * (4 + GUIDE_FLOATS + 1) * sizeof(float);
    CHECK(buffer_create(&g->d, &g->filtered, bytes, VK_BUFFER_USAGE_TRANSFER_SRC_BIT, true));
    memset(g->filtered.mapped, 0, bytes);
    for (unsigned i = 1; i <= 5; ++i)
        CHECK(draw(id, i));
    return true;
}

int main(int argc, char** argv) {
    if (argc != 2 && argc != 3)
        return 1;
    archive = argc == 3 ? argv[2] : NULL;
    int64_t id = rt_frame_create(3, -1, 0);
    if (id <= 0)
        return id < 0 ? 1 : 77;
    bool ok = test(id, argv[1]);
    tenon_rt_destroy(id);
    Device reuse = {0};
    if (!ok || !ngx_module_acquire(&reuse))
        return 1;
    ngx_module_unload(&reuse);
    return 0;
}
