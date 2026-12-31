#define _POSIX_C_SOURCE 200809L
#include "contract.h"
#include "render/paint.h"

static uint8_t display[OUT_W * OUT_H * 3], staging[OUT_W * OUT_H * 3];

static bool refresh(bool verify) {
    CHECK(sample.surface && !verify);
    ++sample.presents;
    return true;
}

static void setup(unsigned mode, bool rr, unsigned factor, bool adaptive) {
    memset(&sample, 0, sizeof(sample));
    sample.mode = mode;
    sample.factor = factor;
    sample.rr = rr;
    sample.adaptive = adaptive;
    sample.limit = 5;
#ifdef NVSDK_NGX_DLSSG_Parameter_UserInterfaceRecompositionEnabled
    sample.ui = !getenv("TENON_DLSS_UI_ALPHA") || strcmp(getenv("TENON_DLSS_UI_ALPHA"), "0");
#endif
    sample.frame.display = display;
    sample.frame.resolved_width = OUT_W;
    sample.frame.resolved_height = OUT_H;
    sample.frame.resolved_count = sample.frame.display_count = OUT_W * OUT_H;
}

static int64_t open_profile(void) {
    int hint = sample.rr ? 'F' : 'K';
    if (sample.adaptive)
        return tenon_dlss_dynamic(2, -1, sample.mode, sample.rr, sample.factor, 0, hint, OUT_W,
                                  OUT_H, 120);
    return tenon_dlss_profile(2, -1, sample.mode, sample.rr, sample.factor, 0, hint, OUT_W, OUT_H,
                              0, 0);
}

static void finish(void) {
    CHECK(sample.starts == sample.stops);
    CHECK(!sample.handles && !sample.parameters && !sample.surfaces);
}

static void render(int64_t id, unsigned index) {
    Frame* f = &sample.frame;
    f->completed = false;
    f->resolved_written = 0;
    f->scene.width = tenon_dlss_dimension(id, 0);
    f->scene.height = tenon_dlss_dimension(id, 1);
    f->scene.current = (Camera){{.25f * index, 0, 0, index >= 3},
                                {1, 0, 0, 0},
                                {0, .5f, 0, 0},
                                {0, 0, -1, 0},
                                {0, 1, .25f, 500}};
    f->scene.jitter = (Vec4){.125f, -.25f, -1, 0};
    Reconstruction* bridge = &sample.ngx.bridge;
    if (index && !bridge->bias.image) {
        VkExtent3D e = bridge->images[INPUT_HDR].extent;
        CHECK(surface_create(&sample.gpu.d, &bridge->bias, VK_FORMAT_R32_SFLOAT, 0, false, e.width,
                             e.height));
    }
    bridge->ready = true;
    f->scene.options = index % 3 ? FILM_PARTICLE_BIAS : 0;
    f->guides_changed = index == 2;
    sample.reset = !index || index == 3;
    sample.calls = sample.presents = sample.real = sample.saves = 0;
    sample.frame_id = index + 1;
    sample.now += 20000000;
    CHECK(tenon_dlss_evaluate(id, .02, index == 3) == !sample.fail_evaluate);
    if (sample.fail_evaluate) {
        CHECK(!f->resolved_written && !sample.ngx.serial);
        return;
    }
    CHECK(sample.ngx.serial == index + 1);
    f->completed = true;
    if (sample.adaptive) {
        CHECK(tenon_dlss_feedback(id, .02) && !tenon_dlss_feedback(id, .02));
        if (index >= 6)
            CHECK(f->scene.width < sample.ngx.bridge.images[INPUT_HDR].extent.width);
    }
    bool shown = false;
    f->display_ready = false;
    f->device_output = sample.factor && !sample.surface && index % 3 != 1;
    const bool direct = f->device_output;
    sample.layered = direct && index % 3 == 2;
    f->display_ready = sample.layered;
    CHECK(generation_needs_alpha(&sample.gpu) == (sample.factor && sample.ui));
    if (sample.factor && !direct) {
        CHECK(!generation_present(f, staging, refresh, &shown));
        display[0] = 19;
        generation_background(f);
        f->display_ready = true;
        Paint paint;
        CHECK(paint_clip(&paint, id, 0, 0, 2, 1));
        CHECK(!!paint.coverage == sample.ui);
        if (sample.ui)
            CHECK(!paint.coverage[0] && !paint.coverage[1]);
        paint_rgb(&paint, display, 0x490000, 255);
        paint_rgb(&paint, display + 3, 0x0000ff, 64);
        paint_rgb(&paint, display + 3, 0x00ff00, 128);
        generation_background(f);
        if (sample.ui)
            CHECK(paint.coverage[0] == 255 && paint.coverage[1] == 160);
        f->display_ready = false;
    }
    const bool archive = sample.factor && index % 3 != 0;
    if (archive)
        CHECK(generation_request(f, "scene.png"));
    CHECK(generation_present(f, direct ? NULL : staging, direct ? NULL : refresh, &shown));
    CHECK(generation_present(f, direct ? NULL : staging, direct ? NULL : refresh, &shown));
    CHECK(shown == (sample.factor && !sample.surface));
    CHECK(sample.real == (unsigned)shown);
    CHECK(sample.calls == (sample.factor ? sample.factor - 1 : 0));
    CHECK(!sample.sampling);
    CHECK(sample.presents == (sample.reset ? 0 : sample.calls));
    CHECK(sample.saves == (archive ? sample.presents : 0));
}

/** Execute the production call chain with fixed and changing subrectangles. */
static void success(unsigned mode, bool rr, unsigned factor, bool dynamic, bool surface) {
    setup(mode, rr, factor, dynamic);
    sample.surface = surface;
    const int64_t id = open_profile();
    CHECK(id == 1 && sample.handles == (factor ? 2u : 1u));
    for (unsigned i = 0; i < (dynamic ? 10u : 5u); ++i)
        render(id, i);
    tenon_rt_destroy(id);
    finish();
}

static void faults(void) {
    setup(1, true, 6, false);
    sample.limit = 3;
    CHECK(!open_profile());
    finish();
    for (unsigned factor = 0; factor <= 2; factor += 2) {
        setup(1, false, factor, false);
        sample.fail_optimum = true;
        CHECK(!open_profile());
        finish();
        setup(1, true, factor, false);
        sample.fail_create = true;
        CHECK(!open_profile());
        finish();
        setup(1, true, factor, false);
        int64_t id = open_profile();
        CHECK(id);
        sample.fail_evaluate = true;
        render(id, 0);
        tenon_rt_destroy(id);
        finish();
    }
}

int main(void) {
    for (unsigned i = 1; i <= 5; ++i) {
        success(i, false, 0, false, false);
        success(i, true, 0, false, false);
    }
    for (unsigned i = 2; i <= 6; ++i)
        success(1, i % 2, i, false, i % 2);
    success(1, true, 2, true, false);
    success(3, false, 4, true, true);
    faults();
    CHECK(!setenv("TENON_DLSS_UI_ALPHA", "0", 1));
    success(1, true, 3, false, false);
    puts("NGX API arguments checked. No NVIDIA device or runtime was exercised.");
    return 0;
}
