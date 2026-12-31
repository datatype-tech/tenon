/** Test-only adapter. Sample real Vulkan images using the exact usage flags of the full client. */
#include "../compute_fixture.h"
#include "render/ngx/live.h"
#include <stdlib.h>
#include <string.h>

extern const uint32_t tenon_spv_overlay[];
extern const size_t tenon_spv_overlay_size;
static Test guides, overlay;
static LiveDevice device;
static unsigned serial, previous, index;

static uint32_t extensions(const LiveDevice* h, LiveExtensions* out) {
    if (!h->instance || !h->gpu || !h->directory || !*h->directory || !h->get_instance ||
        !h->get_device || h->flags != (LIVE_NGX_RR | LIVE_NGX_FG))
        return 1;
    out->count = 3;
    strcpy(out->names[0], "VK_KHR_swapchain");
    strcpy(out->names[1], "VK_KHR_synchronization2");
    strcpy(out->names[2], out->names[1]);
    const char* error = getenv("TENON_PROBE_EXTENSIONS");
    if (error && *error == '1')
        out->count = LIVE_NGX_EXTENSIONS + 1;
    if (error && *error == '2')
        memset(out->names[0], 'x', sizeof(out->names[0]));
    return 0;
}

static uint32_t connect_device(const LiveDevice* h) {
    device = *h;
    return !device.device || device.flags != (LIVE_NGX_RR | LIVE_NGX_FG);
}

static uint32_t limits(const LiveSettings* s, DlssRange* out) {
    *out = (DlssRange){16, 16, 12, 12, 24, 24};
    return s->preset != 1 || s->output_width != 32 || s->output_height != 32 || !s->alpha ||
           s->model != 'E';
}

static uint32_t create(const LiveSettings* s, VkCommandBuffer cmd) {
    return !cmd || s->width != 16 || s->height != 16 || !s->alpha;
}

static void reset(void) {
    release(device.device, &overlay);
    release(device.device, &guides);
    guides = overlay = (Test){0};
    serial = previous = index = 0;
}

static void disconnect_device(void) {
    device = (LiveDevice){0};
}

static uint32_t evaluate(LiveFrame* f) {
    if (!f->cmd || f->width != 16 || f->height != 16 || f->jitter_x != .25f ||
        f->jitter_y != -.25f || f->milliseconds != 20 || f->near_depth != 1 || f->far_depth != 11 ||
        f->view[15] != 1 || !f->clip[0] || index || f->reset != (serial == 0) || !f->bias.view ||
        f->bias.format != VK_FORMAT_R32_SFLOAT)
        return 2;
    Surface views[GUIDE_COUNT] = {0};
    for (unsigned i = 0; i < GUIDE_COUNT; ++i) {
        LiveImage image = f->images[i];
        unsigned size = i == OUTPUT_HDR ? 32 : 16;
        if (!image.image || !image.view || image.width != size || image.height != size)
            return 3;
        views[i].view = image.view;
    }
    if (!guides.pipeline && !prepare(device.device, &guides, views, GUIDE_COUNT, OUTPUT_HDR))
        return 4;
    ++serial;
    Gpu gpu = {.cmd = f->cmd};
    dispatch(&gpu, &guides, 32, 32);
    return 0;
}

static uint32_t generation_limit(void) {
    return 6;
}

/** An interrupted presentation group must reset history before displaying generated frames. */
static uint32_t generate(const LiveFrame* f, const LiveInterpolation* fg) {
    if (!f->cmd || fg->serial != serial || fg->index != ++index || fg->count != 5 ||
        fg->reset != (!previous || previous + 1 != serial))
        return 5;
    LiveImage images[] = {fg->backbuffer, fg->hudless, fg->alpha, fg->output};
    Surface views[4] = {0};
    for (unsigned i = 0; i < 4; ++i) {
        if (!images[i].view || images[i].width != 32 || images[i].height != 32)
            return 6;
        views[i].view = images[i].view;
    }
    if (!overlay.pipeline && !prepare_shader(device.device, &overlay, views, 4, 3,
                                             tenon_spv_overlay, tenon_spv_overlay_size))
        return 7;
    Gpu gpu = {.cmd = f->cmd};
    dispatch(&gpu, &overlay, 32, 32);
    if (index == fg->count) {
        index = 0;
        previous = serial;
    }
    return 0;
}

const LiveApi* tenon_ngx_live(uint32_t version, size_t size) {
    static const LiveApi api = {extensions, connect_device,    limits,           create,  evaluate,
                                reset,      disconnect_device, generation_limit, generate};
    if (getenv("TENON_PROBE_BAD_ABI"))
        return NULL;
    return version == LIVE_NGX_ABI && size == sizeof(api) ? &api : NULL;
}
