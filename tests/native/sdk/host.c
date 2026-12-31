#include "contract.h"
#include <SDL3/SDL_timer.h>

Scenario sample;

int64_t rt_frame_create(int32_t backend, int32_t index, unsigned dlss) {
    CHECK(backend == 2 && index == -1 && !sample.frame.gpu);
    CHECK(!!(dlss & NGX_FG) == !!sample.factor);
    CHECK(!!(dlss & NGX_RR) == sample.rr);
    sample.frame.gpu = &sample.gpu;
    sample.gpu.d.dlss = dlss;
    sample.gpu.d.device = (VkDevice)(void*)&sample.gpu.d;
    sample.gpu.cmd = (VkCommandBuffer)(void*)&sample.gpu;
    sample.gpu.ngx = &sample.ngx;
    sample.ngx.capabilities = capabilities();
    ++sample.starts;
    return 1;
}

Frame* rt_frame(int64_t id) {
    return id == 1 && sample.frame.gpu ? &sample.frame : NULL;
}

void tenon_rt_destroy(int64_t id) {
    CHECK(rt_frame(id));
    ngx_release(&sample.gpu);
    sample.frame.gpu = NULL;
    ++sample.stops;
}

bool commands_begin(Gpu* g) {
    return g == &sample.gpu;
}

bool commands_submit(Gpu* g) {
    return g == &sample.gpu;
}

void gpu_time_mark(Gpu* g, GpuInterval interval) {
    (void)g;
    (void)interval;
}

/** Distinct handles catch swaps among format-compatible inputs. No device is opened. */
bool surface_create(Device* d, Surface* s, VkFormat format, unsigned stride, bool output,
                    uint32_t w, uint32_t h) {
    (void)d;
    (void)output;
    s->image = (VkImage)(void*)s;
    s->view = (VkImageView)(void*)s;
    s->extent = (VkExtent3D){w, h, 1};
    s->format = format;
    s->staging.mapped = stride ? calloc((size_t)w * h, stride) : NULL;
    ++sample.surfaces;
    return !stride || s->staging.mapped;
}

void surface_free(Device* d, Surface* s) {
    (void)d;
    if (s->image) {
        CHECK(sample.surfaces);
        --sample.surfaces;
        free(s->staging.mapped);
        *s = (Surface){0};
    }
}

bool reconstruction_size(Gpu* g, Reconstruction* r, unsigned w, unsigned h, unsigned ow,
                         unsigned oh) {
    g->guides = r;
    r->display = &sample.display;
    r->count = sample.rr ? GUIDE_COUNT : IMAGE_COUNT;
    for (unsigned i = 0; i < r->count; ++i) {
        bool out = i == OUTPUT_HDR;
        VkFormat format = i == INPUT_MOTION                         ? VK_FORMAT_R32G32_SFLOAT
                          : i == INPUT_DEPTH || i == INPUT_DISTANCE ? VK_FORMAT_R32_SFLOAT
                                                                    : VK_FORMAT_R32G32B32A32_SFLOAT;
        CHECK(surface_create(&g->d, &r->images[i], format, 0, out, out ? ow : w, out ? oh : h));
    }
    return reconstruction_area(r, w, h);
}

bool reconstruction_area(Reconstruction* r, unsigned w, unsigned h) {
    r->active = (VkExtent3D){w, h, 1};
    return true;
}

void reconstruction_free(Gpu* g, Reconstruction* bridge) {
    for (unsigned i = 0; i < bridge->count; ++i)
        surface_free(&g->d, bridge->images + i);
    surface_free(&g->d, &bridge->bias);
    bridge->count = 0;
}

bool reconstruction_begin(Gpu* g, Reconstruction* r, const Frame* f) {
    return g == &sample.gpu && f->scene.width == r->active.width &&
           f->scene.height == r->active.height;
}

bool reconstruction_end(Gpu* g, Reconstruction* r, Frame* f) {
    f->resolved_written = f->resolved_count;
    return g == &sample.gpu && r == &sample.ngx.bridge;
}

bool surface_upload(Gpu* g, Surface* s) {
    return g == &sample.gpu && s->staging.mapped;
}

void surface_target(Gpu* g, Surface* s) {
    CHECK(g == &sample.gpu && s->image);
}

bool surface_download(Gpu* g, Surface* s) {
    return g == &sample.gpu && sample.surface && s->staging.mapped;
}

bool present_enabled(const Gpu* g) {
    return g == &sample.gpu && !sample.surface;
}

bool present_sampled(Gpu* g, Surface* image) {
    ++sample.real;
    return present_enabled(g) && image->staging.mapped;
}

bool present_generated(Gpu* g, Surface* image, bool display) {
    if (display)
        ++sample.presents;
    return present_enabled(g) && (!image->staging.mapped || sample.captures);
}

bool surface_staging(Device* d, Surface* s, unsigned stride, VkBufferUsageFlags usage) {
    CHECK(d == &sample.gpu.d && stride == 4 && usage == VK_BUFFER_USAGE_TRANSFER_DST_BIT);
    CHECK(!sample.surface && s->extent.width == OUT_W && s->extent.height == OUT_H);
    if (!s->staging.mapped)
        s->staging.mapped = calloc((size_t)OUT_W * OUT_H, stride);
    return s->staging.mapped != NULL;
}

bool surface_read(Gpu* g, Surface* s) {
    CHECK(g == &sample.gpu && !sample.surface && s->staging.mapped);
    CHECK(sample.presents == sample.calls && !sample.reset);
    ++sample.captures;
    ((uint8_t*)s->staging.mapped)[0] = sample.calls;
    return true;
}

bool generation_png(const char* path, const uint8_t* rgb, int width, int height) {
    CHECK(width == OUT_W && height == OUT_H && rgb && !sample.reset);
    char expected[32];
    snprintf(expected, sizeof(expected), "scene.g%u.png", ++sample.saves);
    CHECK(!strcmp(path, expected) && sample.saves == sample.calls);
    CHECK(sample.surface || rgb[0] == sample.calls);
    return true;
}

unsigned present_refresh(void) {
    return 144;
}

Uint64 SDL_GetTicksNS(void) {
    return sample.now;
}

void SDL_DelayPrecise(Uint64 ns) {
    sample.now += ns;
}
