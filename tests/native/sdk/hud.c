#include "contract.h"

/** Record the lifetime of the two color inputs across all interpolation indices. */
static void color(Surface* image, uint8_t* value, VkExtent3D extent) {
    image->format = VK_FORMAT_R8G8B8A8_UNORM;
    image->image = (VkImage)(void*)image;
    image->view = (VkImageView)(void*)image;
    image->staging.mapped = value;
    image->extent = extent;
}

HudQueue* hud_queue(const Frame* frame) {
    CHECK(frame == &sample.frame);
    return sample.layered ? &sample.display.layers : NULL;
}

Surface* display_sampled(Gpu* g, VkExtent3D extent) {
    CHECK(sample.frame.device_output && !sample.surface && g == &sample.gpu);
    static Surface mixed;
    static uint8_t value = 51, overlay = 73;
    color(&sample.display.rgba, &value, extent);
    color(&mixed, &overlay, extent);
    return sample.layered ? &mixed : &sample.display.rgba;
}

void surface_sample_output(Gpu* g, Surface* s) {
    CHECK(g == &sample.gpu && s == &sample.display.rgba);
    CHECK(sample.layered && !sample.sampling && !sample.calls);
    sample.sampling = true;
}

void surface_blit_sampled(Gpu* g, Surface* s) {
    CHECK(g == &sample.gpu && s == &sample.display.rgba);
    CHECK(sample.layered && sample.sampling && sample.calls == sample.factor - 1);
    sample.sampling = false;
}

bool hud_alpha(Gpu* g, ToneMap* t, Surface* alpha) {
    CHECK(g == &sample.gpu && t == &sample.display && sample.ui && sample.sampling);
    uint8_t* data = alpha->staging.mapped;
    data[0] = 255;
    data[1] = 160;
    return true;
}
