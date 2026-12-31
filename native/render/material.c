#include "../render.h"
#include "../rays.h"
#include "../assets/atlas.h"
#include "projection.h"
#include <string.h>

/** Only the automatic zero-bounce preview continues through glass and off polished surfaces. Explicit
 * bounce counts are kept intact. begin() rebuilds scene.options every frame. */
void tenon_rays_live_glass(int64_t id) {
    Frame* f = rt_frame(id);
    if (f && !f->scene.bounces)
        f->scene.options |= 32u;
}

/** The per-frame value is packed into Scene.options for all Vulkan paths. */
int32_t tenon_rt_texture_filter(int64_t id, int32_t taps) {
    Frame* f = rt_frame(id);
    if (!f || taps < 1 || taps > 16 || (taps & (taps - 1)))
        return 0;
    if (f->anisotropy != (uint32_t)taps) {
        f->anisotropy = taps;
        f->completed = false;
    }
    return 1;
}

static bool vec_ok(Vec4 v, float lo, float hi) {
    return v.x >= lo && v.y >= lo && v.z >= lo && v.x <= hi && v.y <= hi && v.z <= hi;
}

int32_t tenon_rt_absorption(int64_t id, int32_t slot, double r, double g, double b,
                            double distance) {
    Frame* f = rt_frame(id);
    Vec4 next = {r, g, b, distance};
    if (!f || (uint32_t)slot >= f->material_count || !vec_ok(next, 0, 1e20f) ||
        !(distance >= 0 && distance <= 1e38))
        return 0;
    Vec4* current = &f->scene.materials[slot].absorption;
    if (memcmp(current, &next, sizeof(next)) != 0) {
        *current = next;
        ++f->shading;
    }
    return 1;
}

static int32_t paint(int64_t id, int64_t atlas, int32_t slot, double r, double g, double b,
                     double metal, double rough, double transmission, double ior, double er,
                     double eg, double eb, int32_t pattern, double scale, double pr, double pg,
                     double pb, double amount) {
    Frame* f = rt_frame(id);
    Material m = {{r, g, b, metal},     {er, eg, eb, rough}, {transmission, ior, pattern, scale},
                  {pr, pg, pb, amount}, {{0, 0, 0, 0}},      {0, 0, 0, 0}};
    const Atlas* maps = atlas ? get_atlas(atlas) : NULL;
    if (!f || (atlas && !maps) ||
        (slot < 0 ? f->material_count == MAX_MATERIALS : (uint32_t)slot >= f->material_count) ||
        !vec_ok(m.color, 0, 1) || !vec_ok(m.pattern, 0, 1) || !vec_ok(m.emission, 0, 1e4f) ||
        !(metal >= 0 && metal <= 1 && rough >= 0 && rough <= 1 && transmission >= 0 &&
          transmission <= 1 && ior >= 1 && ior <= 4 && pattern >= 0 && pattern <= 5 && scale > 0 &&
          scale <= 1e4 && amount >= 0 && amount <= 1))
        return -1;
    if (slot < 0) {
        f->scene.materials[f->material_count] = m;
        return (int32_t)f->material_count++;
    }
    Material* old = &f->scene.materials[slot];
    m.absorption = old->absorption;
    Mapping mapping[MAP_COUNT];
    if (maps && f->atlas_id == atlas && f->texel_revision == maps->revision) {
        atlas_views(maps, (unsigned)slot, m.maps, mapping);
    } else {
        memcpy(m.maps, old->maps, sizeof(m.maps));
        memcpy(mapping, f->scene.mapping[slot], sizeof(mapping));
        if (maps) {
            Vec4 alpha = maps->mapping[slot][0].rotation_mask;
            mapping[0].rotation_mask.z = alpha.z;
            mapping[0].rotation_mask.w = alpha.w;
            unsigned mode = maps->maps[slot][0].flags & MAP_ALPHA;
            m.maps[0].flags = (m.maps[0].flags & ~MAP_ALPHA) | mode;
        }
    }
    if (f->used[slot] && !compatible_uv(old, &m))
        return -2;
    bool alpha = ((old->maps[0].flags ^ m.maps[0].flags) & MAP_ALPHA) != 0;
    if (f->used[slot]) {
        f->scene.transmissive -= old->surface.x > 0 && old->color.w < 1;
        f->scene.transmissive += m.surface.x > 0 && m.color.w < 1;
        f->shading++;
    }
    *old = m;
    memcpy(f->scene.mapping[slot], mapping, sizeof(mapping));
    if (alpha && f->used[slot]) {
        f->masked = f->blended = false;
        for (uint32_t i = 0; i < f->material_count; ++i) {
            if (!f->used[i])
                continue;
            unsigned flags = f->scene.materials[i].maps[0].flags;
            f->masked |= (flags & MAP_ALPHA) != 0;
            f->blended |= (flags & MAP_BLEND) != 0;
        }
    }
    return slot;
}

int32_t tenon_rt_material(int64_t id, double r, double g, double b, double metal, double rough,
                          double transmission, double ior, double er, double eg, double eb,
                          int32_t pattern, double scale, double pr, double pg, double pb,
                          double amount) {
    return paint(id, 0, -1, r, g, b, metal, rough, transmission, ior, er, eg, eb, pattern, scale,
                 pr, pg, pb, amount);
}

int32_t tenon_rt_revise(int64_t id, int64_t atlas, int32_t slot, double r, double g, double b,
                        double metal, double rough, double transmission, double ior, double er,
                        double eg, double eb, int32_t pattern, double scale, double pr, double pg,
                        double pb, double amount) {
    if (slot < 0)
        return -1;
    return paint(id, atlas, slot, r, g, b, metal, rough, transmission, ior, er, eg, eb, pattern,
                 scale, pr, pg, pb, amount);
}
