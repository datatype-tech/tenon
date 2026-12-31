#include "present_internal.h"
#include "display.h"
#ifdef TENON_NGX
#include "generation.h"
#endif
#include <string.h>

Presentation display_window;

void present_prepare(SDL_Window* window, unsigned width, unsigned height, unsigned latency) {
    display_window =
        (Presentation){.window = window, .width = width, .height = height, .latency = latency};
}

/** Query the current monitor again after a move. The SDL surface fallback may have no WSI binding. */
unsigned present_refresh(void) {
    SDL_DisplayID id = display_window.window ? SDL_GetDisplayForWindow(display_window.window)
                                             : SDL_GetPrimaryDisplay();
    const SDL_DisplayMode* mode = id ? SDL_GetCurrentDisplayMode(id) : NULL;
    return mode && mode->refresh_rate >= 30 && mode->refresh_rate <= 1000
               ? (unsigned)(mode->refresh_rate + .5f)
               : 60;
}

bool present_requested(void) {
    return display_window.window && !display_window.gpu;
}

bool present_enabled(const Gpu* g) {
    return g && g == display_window.gpu;
}

bool present_attach(Gpu* g) {
    Presentation* p = &display_window;
    if (!g->d.surface)
        return true;
    if (!present_requested())
        return false;
    const VkFormat format = VK_FORMAT_R8G8B8A8_UNORM;
    VkFormatProperties props;
    vkGetPhysicalDeviceFormatProperties(g->d.gpu, format, &props);
    VkFormatFeatureFlags need =
        VK_FORMAT_FEATURE_BLIT_SRC_BIT | VK_FORMAT_FEATURE_SAMPLED_IMAGE_FILTER_LINEAR_BIT;
    if ((props.optimalTilingFeatures & need) != need)
        return false;
    p->gpu = g;
    if (!latency_init(p) || !swapchain_size(p) ||
        !surface_create(&g->d, &p->upload, format, 4, false, p->width, p->height))
        return false;
    fprintf(stderr, "Tenon Vulkan presentation: %ux%u, NV low latency %s\n", p->width, p->height,
            g->d.latency == 2 ? "boost"
            : g->d.latency    ? "on"
                              : "off");
    return true;
}

void present_detach(Gpu* g) {
    if (!present_enabled(g))
        return;
    Presentation* p = &display_window;
    vkDeviceWaitIdle(g->d.device);
    surface_free(&g->d, &p->upload);
    swapchain_free(p);
    vkDestroySemaphore(g->d.device, p->timing.clock, NULL);
    p->timing = (Latency){0};
    p->pacing = (Pacing){0};
    p->gpu = NULL;
    present_release_surface(&g->d);
}

void present_close(void) {
    present_detach(display_window.gpu);
    display_window = (Presentation){0};
}

static bool retained(Presentation* p, PresentKind kind) {
    Gpu* g = p->gpu;
    ToneMap* t = g && g->guides ? g->guides->display : NULL;
    if (!t || !t->ready || !commands_begin(g))
        return false;
    if (kind == PRESENT_REAL)
        hud_encode(g, t);
    return swapchain_blit(p, hud_result(t), kind);
}

/** Preserve the last packed device image for window exposes, including after DLSS-G. */
int present_device_frame(const Frame* f, double exposure, int tone) {
    Presentation* p = &display_window;
    if (!display_matches(f, exposure, tone) || !present_enabled(f->gpu) ||
        (f->display_ready && !hud_queue(f)) || f->display_fxaa ||
        (f->display_style && f->display_strength) || f->resolved_width != p->width ||
        f->resolved_height != p->height)
        return 2;
    if (hud_queue(f)) {
        Gpu* g = f->gpu;
        bool alpha = false;
#ifdef TENON_NGX
        alpha = generation_needs_alpha(g);
#endif
        if (!hud_stage(g, g->guides->display, alpha))
            return screen_host(f) ? 2 : 0;
    }
#ifdef TENON_NGX
    bool shown = false;
    if (!generation_present(f, NULL, NULL, &shown))
        return 0;
    if (shown)
        return 1;
#endif
    return retained(p, PRESENT_REAL);
}

bool present_pixels(const uint8_t* rgb, bool redraw) {
    Presentation* p = &display_window;
    Surface* s = &p->upload;
    Gpu* g = p->gpu;
    if (!rgb)
        return redraw && retained(p, PRESENT_REDRAW);
    if (!g)
        return false;
    uint8_t* rgba = s->staging.mapped;
    for (size_t i = 0; i < (size_t)p->width * p->height; ++i) {
        memcpy(rgba + 4 * i, rgb + 3 * i, 3);
        rgba[4 * i + 3] = 255;
    }
    return commands_begin(g) && surface_blit_upload(g, s) &&
           swapchain_blit(p, s, redraw ? PRESENT_REDRAW : PRESENT_REAL);
}

/** Reuse the real frame already supplied as a DLSS-G input, including the HUD. */
bool present_sampled(Gpu* g, Surface* image) {
    if (!present_enabled(g) || !commands_begin(g))
        return false;
    surface_blit_sampled(g, image);
    return swapchain_blit(&display_window, image, PRESENT_REAL);
}

bool present_generated(Gpu* g, Surface* image, bool display) {
    if (!present_enabled(g))
        return false;
    if (!display)
        return commands_submit(g);
    surface_blit_output(g, image);
    return swapchain_blit(&display_window, image, PRESENT_GENERATED);
}
