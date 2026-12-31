#include "mipstream.h"
#include <stdlib.h>
#include <string.h>

static Atlas slots[ATLAS_SLOTS];
static int64_t next = ATLAS_SLOTS;

const Atlas* atlas_slot(unsigned i) {
    return &slots[i];
}

Atlas* get_atlas(int64_t id) {
    if (id <= 0)
        return NULL;
    Atlas* a = &slots[id % ATLAS_SLOTS];
    return a->id == id ? a : NULL;
}

void atlas_changed(Atlas* a) {
    static uint32_t token;
    a->revision = ++token;
}

const uint32_t* atlas_pixels(const Atlas* a) {
    return a->pool && a->pool->joined ? a->pool->joined : a->pixels;
}

uint32_t atlas_size(const Atlas* a) {
    return a->pool && a->pool->joined ? a->pool->count : a->count;
}

int64_t tenon_texture_create(void) {
    if (next > INT64_MAX - ATLAS_SLOTS)
        return -1;
    for (int i = 0; i < ATLAS_SLOTS; ++i) {
        if (slots[i].id)
            continue;
        slots[i].id = next + i;
        atlas_changed(&slots[i]);
        next += ATLAS_SLOTS;
        return slots[i].id;
    }
    return -1;
}

void tenon_texture_release(int64_t id) {
    Atlas* a = get_atlas(id);
    if (!a)
        return;
    forget_images(a);
    for (unsigned i = 0; i < MAX_MATERIALS; ++i)
        free(a->instances[i]);
    free(a->height_scratch);
    tvt_release(a->pool);
    free(a->pixels);
    *a = (Atlas){0};
}

int32_t tenon_texture_load(int64_t id, int32_t material, int32_t slot, const char* path) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)material >= MAX_MATERIALS || (unsigned)slot >= MAP_COUNT || !path)
        return 0;
    if (a->pool && a->pool->links[material][slot])
        return 0;
    Texture* t = &a->maps[material][slot];
    unsigned coverage_flags = t->flags & MAP_ALPHA;
    if (!decode_image(a, t, path, NULL, 0, slot == 0 || slot == 2))
        return 0;
    t->flags |= MAP_PROJECT | coverage_flags;
    return 1;
}

/** Same 10 fractional bits as glTF normalTexture.scale / occlusionTexture.strength.
 * A virtual binding can exist before the first mip is resident. Its slot
 * keeps the flags across changes of the resident image. */
int32_t tenon_texture_gain(int64_t id, int32_t material, int32_t slot, double amount) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)material >= MAX_MATERIALS || (slot != 3 && slot != 4) ||
        !(amount >= 0 && amount <= (slot == 3 ? 32 : 1)))
        return 0;
    Texture* t = &a->maps[material][slot];
    if (!t->width && (!a->pool || !a->pool->links[material][slot]))
        return 0;
    const unsigned flags =
        (t->flags & ~(65535u << 8)) | 32u | ((uint32_t)(amount * 1024 + .5) << 8);
    if (t->flags != flags) {
        t->flags = flags;
        atlas_changed(a);
    }
    return 1;
}

int32_t tenon_texture_opacity(int64_t id, int32_t material, const char* path) {
    Atlas* a = get_atlas(id);
    if (!a || a->pending || (unsigned)material >= MAX_MATERIALS || !path || !*path)
        return 0;
    if (a->pool && a->pool->links[material][0])
        return 0;
    Texture* base = &a->maps[material][0];
    if (!base->width || !atlas_opacity(a, base, path))
        return 0;
    if (!(base->flags & MAP_ALPHA))
        return tenon_texture_alpha(id, material, 1, 1, .5);
    return 1;
}

int32_t tenon_texture_alpha(int64_t id, int32_t material, int32_t mode, double value,
                            double cutoff) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)material >= MAX_MATERIALS || (unsigned)mode > 2 ||
        !(value >= 0 && value <= 1 && cutoff >= 0 && cutoff <= 1))
        return 0;
    Texture* t = &a->maps[material][0];
    unsigned flag = mode == 1 ? MAP_MASK : mode == 2 ? MAP_BLEND : 0;
    Vec4* mask = &a->mapping[material][0].rotation_mask;
    if ((t->flags & MAP_ALPHA) == flag && mask->z == (float)cutoff && mask->w == (float)value)
        return 2;
    t->flags = (t->flags & ~MAP_ALPHA) | flag;
    mask->z = (float)cutoff;
    mask->w = (float)value;
    return 1;
}

#ifndef TENON_PORTABLE
typedef struct {
    uint8_t* dst;
    const uint8_t* source;
} AtlasCopy;

static void changed(void* ctx, uint32_t src, uint32_t dst, uint32_t bytes) {
    (void)src;
    AtlasCopy* copy = ctx;
    memcpy(copy->dst + dst, copy->source + dst, bytes);
}
int32_t tenon_texture_attach(int64_t id, int64_t frame) {
    const Atlas* a = get_atlas(id);
    Frame* f = rt_frame(frame);
    if (!a || !f || a->pending)
        return 0;
    uint32_t count = atlas_size(a), size = count * 4;
    if (size && (f->texel_bytes != size || a->revision != f->texel_revision)) {
        uint32_t* p = realloc(f->texels, size);
        if (!p)
            return 0;
        f->texels = p;
        TexDelta plan = atlas_delta(a);
        f->updates = plan;
        if (plan.count) {
            memcpy(f->ranges, plan.ranges, plan.count * sizeof(TexKeep));
            f->updates.ranges = f->ranges;
        }
        if (!tex_matches(plan, f->texel_revision, f->texel_bytes))
            plan.count = 0;
        AtlasCopy copy = {(uint8_t*)p, (const uint8_t*)atlas_pixels(a)};
        tex_apply(plan, size, false, changed, &copy);
        f->texel_revision = a->revision;
        f->texel_bytes = size;
    }
    page_feedback_bind(&f->feedback, a->pool ? a->pool->feedback : NULL);
    f->atlas_id = id;
    f->texel_count = count;
    f->scene.dome = a->dome;
    f->scene.baked = a->baked;
    f->masked = f->blended = false;
    for (uint32_t i = 0; i < f->material_count; ++i) {
        atlas_views(a, i, f->scene.materials[i].maps, f->scene.mapping[i]);
        if (!f->used[i])
            continue;
        f->masked |= (a->maps[i][0].flags & MAP_ALPHA) != 0;
        f->blended |= (a->maps[i][0].flags & MAP_BLEND) != 0;
    }
    /** The acceleration structure refers only to vertex positions. Pixel changes and atlas
     * migrations require a texel transfer but leave compute traversal nodes valid. */
    f->texels_dirty = true;
    ++f->shading;
    return 1;
}
#endif
