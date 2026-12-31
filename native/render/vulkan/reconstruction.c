#include "display.h"
#include <math.h>
#include <string.h>

void reconstruction_free(Gpu* g, Reconstruction* bridge) {
    display_destroy(g, bridge);
    surface_free(&g->d, &bridge->bias);
    for (unsigned i = 0; i < bridge->count; i++)
        surface_free(&g->d, bridge->images + i);
    bridge->count = 0;
    bridge->active = (VkExtent3D){0};
    bridge->ready = false;
    if (g->guides == bridge)
        g->guides = NULL;
}

/** Keep the binary hint on the GPU. Scenes without authored or live particles
 * need neither the image nor per-tile storage for the optional plane. */
bool reconstruction_particles(Gpu* g, Reconstruction* r) {
    if (r->bias.image)
        return true;
    VkExtent3D e = r->images[INPUT_HDR].extent;
    if (surface_create(&g->d, &r->bias, VK_FORMAT_R32_SFLOAT, 0, false, e.width, e.height))
        return true;
    surface_free(&g->d, &r->bias);
    return false;
}

/** Keep resource descriptors at their allocated size. Only the active origin rectangle is valid. */
bool reconstruction_area(Reconstruction* r, unsigned width, unsigned height) {
    VkExtent3D capacity = r->images[INPUT_HDR].extent;
    if (!r->count || !width || !height || width > capacity.width || height > capacity.height)
        return false;
    r->active = (VkExtent3D){width, height, 1};
    r->ready = false;
    return true;
}

/** Color, motion and depth stay on device for SR, DLAA and RR. Only RR needs material guides. */
bool reconstruction_size(Gpu* g, Reconstruction* bridge, unsigned w, unsigned h, unsigned ow,
                         unsigned oh) {
    const bool traced = g->d.dlss & (NGX_SR | NGX_RR);
    bridge->count = (g->d.dlss & NGX_RR) ? GUIDE_COUNT : IMAGE_COUNT;
    for (unsigned i = 0; i < bridge->count; ++i) {
        bool output = i == OUTPUT_HDR;
        bool scalar = i == INPUT_DEPTH || i == INPUT_DISTANCE;
        VkFormat format = scalar              ? VK_FORMAT_R32_SFLOAT
                          : i == INPUT_MOTION ? VK_FORMAT_R32G32_SFLOAT
                                              : VK_FORMAT_R32G32B32A32_SFLOAT;
        unsigned stride = scalar ? 4 : i == INPUT_MOTION ? 8 : 16;
        if (traced)
            stride = 0;
        if (!surface_create(&g->d, bridge->images + i, format, stride, output, output ? ow : w,
                            output ? oh : h)) {
            reconstruction_free(g, bridge);
            return false;
        }
    }
    if (traced)
        g->guides = bridge;
    return reconstruction_area(bridge, w, h);
}

bool reconstruction_create(Gpu* g, Reconstruction* bridge, const Frame* f) {
    return reconstruction_size(g, bridge, f->scene.width, f->scene.height, f->resolved_width,
                               f->resolved_height);
}

/** Allocate staging lazily for legacy providers and edited pixels. */
static bool override_storage(Device* d, Surface* s, unsigned stride) {
    return surface_staging(d, s, stride, VK_BUFFER_USAGE_TRANSFER_SRC_BIT);
}

/** Keep the sampled images stable across submissions. The CPU may update HDR and AOVs. */
bool reconstruction_begin(Gpu* g, Reconstruction* bridge, const Frame* f) {
    Surface* surfaces = bridge->images;
    VkExtent3D size = bridge->active;
    if (!bridge->count || size.width != f->scene.width || size.height != f->scene.height ||
        f->pixel_count != (size_t)size.width * size.height)
        return false;
    if (bridge->count == GUIDE_COUNT && !bridge->ready)
        return false;
    const bool rr = bridge->count == GUIDE_COUNT;
    const bool direct = bridge->ready && (f->scene.options & FILM_GUIDES) && !f->guides_changed;
    const bool hdr = direct && !f->hdr_changed && !bridge->hdr_overridden;
    if (!hdr && (!f->pixels || !override_storage(&g->d, surfaces + INPUT_HDR, sizeof(Vec4))))
        return false;
    if (!direct && (!override_storage(&g->d, surfaces + INPUT_DEPTH, 4) ||
                    !override_storage(&g->d, surfaces + INPUT_MOTION, 8)))
        return false;
    if (rr && !direct &&
        (!override_storage(&g->d, surfaces + INPUT_NORMAL, 16) ||
         !override_storage(&g->d, surfaces + INPUT_DISTANCE, 4)))
        return false;
    Vec4* color = surfaces[INPUT_HDR].staging.mapped;
    float* depth = surfaces[INPUT_DEPTH].staging.mapped;
    float* motion = surfaces[INPUT_MOTION].staging.mapped;
    Camera c = f->scene.current;
    float near = c.lens.z, far = c.lens.w;
    Vec4* normal = surfaces[INPUT_NORMAL].staging.mapped;
    float* distance = surfaces[INPUT_DISTANCE].staging.mapped;
    if (!(near > 0 && far > near))
        return false;
    if (hdr) {
        if (!commands_begin(g))
            return false;
        surface_target(g, surfaces + OUTPUT_HDR);
        return true;
    }
    bridge->hdr_overridden = true;
    if (direct) {
        for (size_t i = 0; i < f->pixel_count; i++) {
            color[i] = f->pixels[i].color_depth;
            color[i].w = 1;
        }
    } else
        for (size_t i = 0; i < f->pixel_count; i++) {
            Pixel p = f->pixels[i];
            color[i] = p.color_depth;
            color[i].w = 1;
            float z = p.color_depth.w;
            float projected = z > 0 ? (z - near) / (far - near) : 1;
            if (z > 0 && !c.origin.w)
                projected *= far / z;
            depth[i] = fmaxf(0, fminf(1, projected));
            motion[2 * i] = p.motion_id.x;
            motion[2 * i + 1] = p.motion_id.y;
            if (bridge->count == GUIDE_COUNT) {
                normal[i] = p.normal_roughness;
                distance[i] = p.albedo_distance.w;
            }
        }
    if (!commands_begin(g))
        return false;
    const unsigned uploads = direct ? 1 : bridge->count;
    for (unsigned i = 0; i < uploads; i++)
        if (i != OUTPUT_HDR && i != INPUT_DIFFUSE && i != INPUT_SPECULAR &&
            !surface_region(g, surfaces + i, size))
            return false;
    /** HDR, depth and motion can be edited on CPU. RR also permits normal and distance
     * overrides. Its albedo and specular guides are always device generated. */
    if (g->profile.pool)
        g->profile.upload_bytes += f->pixel_count * (direct ? 16u : (rr ? 48u : 28u));
    surface_target(g, surfaces + OUTPUT_HDR);
    return true;
}

bool reconstruction_end(Gpu* g, Reconstruction* bridge, Frame* f) {
    Surface* s = bridge->images + OUTPUT_HDR;
    if (s->extent.width != f->resolved_width || s->extent.height != f->resolved_height ||
        f->resolved_count != (size_t)s->extent.width * s->extent.height)
        return false;
    if (f->device_output)
        return display_encode(g, bridge, f);
    if (!f->resolved || !surface_staging(&g->d, s, sizeof(Vec4), VK_BUFFER_USAGE_TRANSFER_DST_BIT) ||
        !surface_download(g, s))
        return false;
    if (g->profile.pool)
        g->profile.output_bytes += f->resolved_count * sizeof(Vec4);
    const Vec4* pixels = s->staging.mapped;
    for (size_t i = 0; i < f->resolved_count; i++) {
        if (!isfinite(pixels[i].x) || !isfinite(pixels[i].y) || !isfinite(pixels[i].z))
            return false;
    }
    memcpy(f->resolved, pixels, f->resolved_count * sizeof(Vec4));
    f->resolved_written = f->resolved_count;
    return true;
}
