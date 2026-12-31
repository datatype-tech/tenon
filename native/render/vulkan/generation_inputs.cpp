#include "generation_internal.hpp"
#include <cstring>

void generation_pack(Surface& image, const Frame& frame) {
    auto* dst = static_cast<uint8_t*>(image.staging.mapped);
    for (size_t i = 0; i < frame.display_count; ++i) {
        std::memcpy(dst + 4 * i, frame.display + 3 * i, 3);
        dst[4 * i + 3] = 255;
    }
}

/** Only CPU overlays and the surface path need a separate pair of RGBA copies.
 * Allocate the pair together so a failed first attempt can be retried safely. */
static bool host_inputs(Gpu* g, Generation& gen) {
    if (gen.real.image)
        return true;
    const auto e = gen.output.extent;
    const auto f = gen.output.format;
    if (surface_create(&g->d, &gen.real, f, 4, false, e.width, e.height) &&
        surface_create(&g->d, &gen.hudless, f, 4, false, e.width, e.height))
        return true;
    surface_free(&g->d, &gen.real);
    surface_free(&g->d, &gen.hudless);
    return false;
}

bool generation_needs_alpha(const Gpu* g) {
    Generation* gen = g->ngx ? g->ngx->generation : nullptr;
    return gen && gen->alpha.image;
}

void generation_invalidate(const Frame* frame) {
    Ngx* n = frame->gpu ? frame->gpu->ngx : nullptr;
    if (n && n->generation)
        n->generation->background = 0;
}

void generation_background(const Frame* frame) {
    Ngx* n = frame->gpu ? frame->gpu->ngx : nullptr;
    Generation* gen = n ? n->generation : nullptr;
    if (!gen || gen->background == n->serial || !frame->display ||
        frame->display_count != frame->resolved_count ||
        frame->display_count != size_t(gen->output.extent.width) * gen->output.extent.height ||
        !host_inputs(frame->gpu, *gen))
        return;
    generation_pack(gen->hudless, *frame);
    if (gen->alpha.image)
        std::memset(gen->alpha.staging.mapped, 0, frame->display_count);
    gen->background = n->serial;
}

uint8_t* generation_coverage(const Frame* frame) {
    Ngx* n = frame->gpu ? frame->gpu->ngx : nullptr;
    Generation* gen = n ? n->generation : nullptr;
    if (!gen || !n->serial || gen->background != n->serial || frame->display_pass ||
        frame->display_count != frame->resolved_count)
        return nullptr;
    return static_cast<uint8_t*>(gen->alpha.staging.mapped);
}

/** Both color descriptors are read-only. Without a HUD they name the same
 * device image, and the empty alpha plane can stay resident across frames. */
bool generation_inputs(Gpu* g, Generation& gen) {
    if (gen.device) {
        gen.source = display_sampled(g, gen.output.extent);
        if (!gen.source)
            return false;
        ToneMap* t = g->guides->display;
        gen.base = &t->rgba;
        if (gen.base != gen.source) {
            surface_sample_output(g, gen.base);
            gen.blank_alpha = false;
            if (gen.alpha.image && !hud_alpha(g, t, &gen.alpha))
                return false;
            if (std::getenv("TENON_NGX_TRACE"))
                fprintf(stderr, "Tenon NGX: device HUD serial=%llu alpha=%d\n",
                        (unsigned long long)g->ngx->serial, gen.alpha.image != VK_NULL_HANDLE);
            return true;
        }
    } else {
        gen.source = &gen.real;
        gen.base = &gen.hudless;
        if (!surface_upload(g, &gen.real) || !surface_upload(g, &gen.hudless))
            return false;
    }
    if (!gen.alpha.image || (gen.device && gen.blank_alpha))
        return true;
    if (gen.device) {
        const auto e = gen.alpha.extent;
        std::memset(gen.alpha.staging.mapped, 0, size_t(e.width) * e.height);
    }
    if (!surface_upload(g, &gen.alpha))
        return false;
    gen.blank_alpha = gen.device;
    return true;
}
