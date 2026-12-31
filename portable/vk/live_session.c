#ifdef TENON_COMPUTE
#include "live.h"
#include "pace.h"
#include <math.h>
#include <string.h>

void live_reset(void) {
    live.api->release();
    live_generation_end();
    live_free_planes();
    live.settings = (LiveSettings){0};
    live.frame = (LiveFrame){0};
    live.resolution = (DlssResolution){0};
    live.sample = 0;
    live.ready = false;
    live.first = true;
    live.previous = 0;
}

/** A failed resize may leave dimensions in settings but no usable feature. */
bool live_resize(void) {
    if (live.ready && live.settings.output_width == (unsigned)screen.width &&
        live.settings.output_height == (unsigned)screen.height)
        return true;
    return live_rebuild();
}

/** Reuse the existing device and compute pipelines for compatible model changes. */
bool live_rebuild(void) {
    live_reset();
    LiveSettings* cfg = &live.settings;
    cfg->preset = neural.preset;
    cfg->dynamic = neural.target != 0;
    const char* ui = getenv("TENON_DLSS_UI_ALPHA");
    cfg->alpha = neural.generation && (!ui || strcmp(ui, "0"));
    cfg->model = neural.rr ? neural.rr_model : neural.sr_model;
    cfg->output_width = screen.width;
    cfg->output_height = screen.height;
    DlssRange bounds;
    if (!live_check(live.api->range(cfg, &bounds), "input range") ||
        !dlss_size(bounds, screen.width, screen.height, &cfg->width, &cfg->height) ||
        (cfg->preset == 5 &&
         (cfg->width != cfg->output_width || cfg->height != cfg->output_height)))
        return false;
    if (neural.info && getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: optimal=%ux%u minimum=%ux%u maximum=%ux%u\n", bounds.w,
                bounds.h, bounds.min_w ? bounds.min_w : bounds.w,
                bounds.min_h ? bounds.min_h : bounds.h, bounds.max_w ? bounds.max_w : bounds.w,
                bounds.max_h ? bounds.max_h : bounds.h);
    if (neural.target &&
        !dlss_interval(&live.resolution, bounds, screen.width, screen.height, neural.target)) {
        fputs("Tenon NGX: dynamic input range unavailable\n", stderr);
        return false;
    }
    if (!live_planes() || !live_generation_init() || !live_descriptors() || !compute_record() ||
        !live_check(live.api->create(cfg, vk.cmd), "create") || !compute_submit())
        return false;
    live.ready = true;
    neural.width = cfg->width;
    neural.height = cfg->height;
    neural.minimum_width = live.resolution.min_w;
    neural.minimum_height = live.resolution.min_h;
    printf("Tenon | Vulkan NGX %s%s %ux%u -> %ux%u preset=%u model=%c target=%u\n",
           cfg->preset == 5 ? "DLAA" : "DLSS", neural.rr ? " + RR" : "", cfg->width, cfg->height,
           cfg->output_width, cfg->output_height, cfg->preset, cfg->model ? (int)cfg->model : '-',
           neural.target);
    return true;
}

static float radical(unsigned i, unsigned base) {
    double value = 0, weight = 1;
    while (i) {
        weight /= base;
        value += (i % base) * weight;
        i /= base;
    }
    return (float)(value - .5);
}

/** The live camera already stores unit axes and a focal length in output pixels.
 * Use unjittered row vectors, a positive forward axis and a zero-to-one depth. */
static void matrices(const PortPacket* p, LiveFrame* frame) {
    const float(*data)[4] = p->data;
    const int axes[] = {2, 3, 1};
    float* view = frame->view;
    float* clip = frame->clip;
    for (int i = 0; i < 3; ++i) {
        const float* axis = data[axes[i]];
        view[i] = axis[0];
        view[4 + i] = axis[1];
        view[8 + i] = axis[2];
        view[12 + i] = -(axis[0] * data[0][0] + axis[1] * data[0][1] + axis[2] * data[0][2]);
    }
    view[15] = 1.f;
    const bool ortho = data[0][3] != 0;
    const float near_plane = .04f, far_plane = 100000.f;
    frame->near_depth = near_plane;
    frame->far_depth = far_plane;
    clip[0] = 2.f * data[1][3] / p->width;
    clip[5] = 2.f * data[1][3] / p->height;
    clip[10] = (ortho ? 1.f : far_plane) / (far_plane - near_plane);
    clip[14] = -near_plane * clip[10];
    clip[11] = ortho ? 0.f : 1.f;
    clip[15] = ortho ? 1.f : 0.f;
}

/** Pack the current rectangle before the motion rows are appended. The two
 * vectors used by the ordinary stationary-pixel cache are free in this mode. */
bool live_prepare(PortPacket* p) {
    if (!live_resize())
        return false;
    double now = port_seconds();
    /** Offline renders advance by simulated ticks. A slow GPU or shader compiler
     * does not introduce a pause into a fixed-step recording. */
    bool fixed = !port_realtime && (headless || (limit && stride));
    double seconds = fixed ? neural.steps / 60.0 : now - live.previous;
    live.begin = now;
    LiveFrame* f = &live.frame;
    f->cmd = vk.cmd;
    f->width = neural.width = neural.target ? live.resolution.width : live.settings.width;
    f->height = neural.height = neural.target ? live.resolution.height : live.settings.height;
    f->reset = live.first || !p->data[176][3] || seconds > 1.0;
    if (f->reset)
        live.sample = 0;
    f->milliseconds = seconds > 0 && seconds <= 1.0 && (fixed || !live.first)
                          ? (float)(seconds * 1000)
                          : 1000.f / 60;
    double ratio = (double)p->width / f->width;
    unsigned period = (unsigned)round(8 * ratio * ratio);
    unsigned k = live.sample % period + 1;
    f->jitter_x = radical(k, 2);
    f->jitter_y = radical(k, 3);
    matrices(p, f);
    float values[] = {f->width,    f->height,   f->jitter_x,     f->jitter_y,
                      f->clip[10], f->clip[14], live.sample % 8, f->reset};
    memcpy(p->data + 186, values, sizeof(values));
    *(uint32_t*)live.status.mapped = 0;
    return true;
}

bool live_complete(void) {
    if (*(const uint32_t*)live.status.mapped) {
        fputs("Tenon NGX: invalid reconstruction samples\n", stderr);
        return false;
    }
    ++neural.evaluations;
    neural.resets += live.frame.reset;
    live.previous = live.begin;
    live.first = false;
    ++live.sample;
    if (getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: live frame=%llu input=%ux%u reset=%u jitter=%g,%g\n",
                (unsigned long long)neural.evaluations, neural.width, neural.height,
                live.frame.reset, live.frame.jitter_x, live.frame.jitter_y);
    neural.jitter_x = live.frame.jitter_x;
    neural.jitter_y = live.frame.jitter_y;
    neural.reset = live.frame.reset;
    neural.milliseconds = live.frame.milliseconds;
    dlss_feedback(&live.resolution, port_seconds() - live.begin);
    return true;
}
#endif
