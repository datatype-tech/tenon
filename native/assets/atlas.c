#include "mipstream.h"
#include <stdlib.h>
#include <string.h>

// TML material slots and separate glTF documents can name the same file.
// The mip chain depends on the transfer function, but not on the sampler.
typedef struct FileImage {
    struct FileImage* next;
    Texture image;
    bool srgb;
    char path[];
} FileImage;

bool decode_image(Atlas* a, Texture* t, const char* path, const uint8_t* bytes, int length,
                  bool srgb) {
    if (!path)
        return decode_bitmap(a, t, NULL, bytes, length, srgb);
    for (FileImage* entry = a->files; entry; entry = entry->next) {
        if (entry->srgb == srgb && !strcmp(entry->path, path)) {
            *t = entry->image;
            return true;
        }
    }
    FileImage* entry = malloc(sizeof(*entry) + strlen(path) + 1);
    if (!entry)
        return false;
    if (!decode_bitmap(a, t, path, NULL, 0, srgb)) {
        free(entry);
        return false;
    }
    strcpy(entry->path, path);
    entry->image = *t;
    entry->srgb = srgb;
    entry->next = a->files;
    a->files = entry;
    return true;
}

enum { SLOTS = 16 };
static Atlas slots[SLOTS];
static int64_t next = SLOTS;

Atlas* get_atlas(int64_t id) {
    if (id <= 0)
        return NULL;
    Atlas* a = &slots[id % SLOTS];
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
    if (next > INT64_MAX - SLOTS)
        return -1;
    for (int i = 0; i < SLOTS; ++i) {
        if (slots[i].id)
            continue;
        slots[i].id = next + i;
        atlas_changed(&slots[i]);
        next += SLOTS;
        return slots[i].id;
    }
    return -1;
}

void tenon_texture_release(int64_t id) {
    Atlas* a = get_atlas(id);
    if (!a)
        return;
    while (a->files) {
        FileImage* next = a->files->next;
        free(a->files);
        a->files = next;
    }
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

int32_t tenon_texture_opacity(int64_t id, int32_t material, const char* path) {
    Atlas* a = get_atlas(id);
    if (!a || a->pending || (unsigned)material >= MAX_MATERIALS || !path || !*path)
        return 0;
    if (a->pool && a->pool->links[material][0])
        return 0;
    Texture* base = &a->maps[material][0];
    Texture copy;
    // The source might also be an emissive texture or belong to a second
    // material. Use the freshly allocated image and leave the cache intact.
    if (!base->width || !decode_bitmap(a, &copy, path, NULL, 0, true))
        return 0;
    if (base->width != copy.width || base->height != copy.height) {
        a->count = copy.offset;
        a->pending = 0;
        return 0;
    }
    for (unsigned i = 0; i < base->width * base->height; ++i) {
        uint32_t color = a->pixels[base->offset + i];
        uint32_t mask = a->pixels[copy.offset + i] & 255u;
        uint32_t alpha = ((color >> 24) * mask + 127u) / 255u;
        a->pixels[copy.offset + i] = (color & 0xffffffu) | (alpha << 24);
    }
    base->offset = copy.offset;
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
    f->atlas_id = id;
    f->texel_count = count;
    f->scene.dome = a->dome;
    f->scene.baked = a->baked;
    f->masked = f->blended = false;
    for (uint32_t i = 0; i < f->material_count; ++i) {
        memcpy(f->scene.materials[i].maps, a->maps[i], sizeof(a->maps[i]));
        memcpy(f->scene.mapping[i], a->mapping[i], sizeof(a->mapping[i]));
        f->masked |= (a->maps[i][0].flags & MAP_ALPHA) != 0;
        f->blended |= (a->maps[i][0].flags & MAP_BLEND) != 0;
    }
    f->dirty = true;
    return 1;
}
#endif
