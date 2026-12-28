#include "atlas.h"
#include "regions.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

// A serial names one loaded file in one region library. A path by itself
// is only a cache key inside the same atlas. Never hold a pointer to a
// donor after a call: either scene may be released on the next game tick.
typedef struct FileImage {
    struct FileImage* next;
    Texture image;
    uint64_t serial, mask;
    bool srgb;
    char path[];
} FileImage;

void forget_images(Atlas* a) {
    while (a->files) {
        FileImage* next = a->files->next;
        free(a->files);
        a->files = next;
    }
}

bool atlas_reserve(Atlas* a, uint32_t count) {
    if (count > MAX_TEXELS - a->count)
        return false;
    uint32_t end = a->count + count;
    if (end <= a->capacity)
        return true;
    uint32_t size = a->capacity ? a->capacity : 1024;
    while (size < end)
        size = size > MAX_TEXELS / 2 ? MAX_TEXELS : size * 2;
    uint32_t* pixels = realloc(a->pixels, (size_t)size * sizeof(*pixels));
    if (!pixels)
        return false;
    a->pixels = pixels;
    a->capacity = size;
    return true;
}

static bool available(const Atlas* from, const Atlas* to) {
    return from != to && from->id && !from->pending && !from->written;
}

// Static data occupies the prefix even when the donor also streams TVT.
// GPU copies are optional. A change in source revision or size at submission
// falls back to uploading the new atlas from its complete CPU shadow.
static bool retain(Atlas* a, const Atlas* from, uint32_t offset, uint32_t size) {
    if (offset > from->count || size > from->count - offset || !atlas_reserve(a, size))
        return false;
    memcpy(a->pixels + a->count, from->pixels + offset, size * 4u);
    uint32_t bytes = atlas_size(from) * 4u;
    TexDelta* d = &a->inherited;
    if (!d->count)
        *d = (TexDelta){a->keeps, 0, from->revision, bytes};
    if (d->previous == from->revision && d->bytes == bytes && offset + size <= bytes / 4u &&
        d->count < MAX_MATERIALS * MAP_COUNT + 1)
        a->keeps[d->count++] = (TexKeep){offset * 4u, a->count * 4u, size * 4u};
    a->count += size;
    region_reused(size * 4u);
    return true;
}

static bool reuse_file(Atlas* a, Texture* t, uint64_t serial, uint64_t mask, bool srgb) {
    for (unsigned i = 0; i < ATLAS_SLOTS; ++i) {
        const Atlas* from = atlas_slot(i);
        if (!available(from, a))
            continue;
        for (const FileImage* entry = from->files; entry; entry = entry->next) {
            if (entry->serial != serial || entry->mask != mask || entry->srgb != srgb)
                continue;
            Texture map = entry->image;
            uint32_t start = a->count;
            if (!retain(a, from, map.offset, (uint32_t)mip_size(map.width, map.height)))
                return false;
            map.offset = start;
            *t = map;
            return true;
        }
    }
    return false;
}

bool decode_image(Atlas* a, Texture* t, const char* path, const uint8_t* bytes, int length,
                  bool srgb) {
    if (!path)
        return decode_bitmap(a, t, NULL, bytes, length, srgb);
    uint64_t serial = region_serial(path);
    for (FileImage* entry = a->files; entry; entry = entry->next) {
        if (!entry->mask && entry->srgb == srgb && entry->serial == serial &&
            !strcmp(entry->path, path)) {
            *t = entry->image;
            return true;
        }
    }
    FileImage* entry = malloc(sizeof(*entry) + strlen(path) + 1);
    if (!entry)
        return false;
    if (!(serial && reuse_file(a, t, serial, 0, srgb)) &&
        !decode_bitmap(a, t, path, NULL, 0, srgb)) {
        free(entry);
        return false;
    }
    strcpy(entry->path, path);
    entry->image = *t;
    entry->serial = serial;
    entry->mask = 0;
    entry->srgb = srgb;
    entry->next = a->files;
    a->files = entry;
    return true;
}

bool reuse_dome(Atlas* a, uint64_t serial, double yaw, double ev) {
    const double angle = yaw * 3.141592653589793 / 180;
    for (unsigned i = 0; i < ATLAS_SLOTS; ++i) {
        const Atlas* from = atlas_slot(i);
        if (!available(from, a) || from->dome_serial != serial)
            continue;
        Dome d = from->dome;
        Texture* t = &d.image;
        uint32_t count = (uint32_t)mip_size(t->width, t->height);
        uint32_t start = a->count;
        uint32_t table = t->flags ? t->height * (t->width + 1u) : 0;
        if (!retain(a, from, t->offset, count + table))
            return false;
        t->offset = start;
        t->flags = table ? start + count : 0;
        d.control = (Vec4){cos(angle), sin(angle), exp2(ev), d.control.w};
        a->dome = d;
        a->dome_serial = serial;
        return true;
    }
    return false;
}

static bool composite(Atlas* a, Texture* base, const char* path, Texture* out) {
    Texture copy;
    // The source might also be an emissive texture or belong to a second
    // material. Use the freshly allocated image and leave the cache intact.
    if (!decode_bitmap(a, &copy, path, NULL, 0, true))
        return false;
    if (base->width != copy.width || base->height != copy.height) {
        a->count = copy.offset;
        a->pending = 0;
        return false;
    }
    for (unsigned i = 0; i < base->width * base->height; ++i) {
        uint32_t color = a->pixels[base->offset + i];
        uint32_t opacity = a->pixels[copy.offset + i] & 255u;
        uint32_t alpha = ((color >> 24) * opacity + 127u) / 255u;
        a->pixels[copy.offset + i] = (color & 0xffffffu) | (alpha << 24);
    }
    *out = copy;
    return true;
}

bool atlas_opacity(Atlas* a, Texture* base, const char* path) {
    // Only cache a single mask on an original colour file. Applying another
    // mask to an already composited image must multiply alpha again.
    uint64_t source = 0, mask = region_serial(path);
    if (mask) {
        for (FileImage* p = a->files; p; p = p->next) {
            if (p->image.offset == base->offset && !p->mask && p->srgb) {
                source = p->serial;
                break;
            }
        }
    }
    Texture copy;
    if (source) {
        for (FileImage* p = a->files; p; p = p->next) {
            if (p->serial == source && p->mask == mask) {
                base->offset = p->image.offset;
                return true;
            }
        }
    }
    if (!(source && reuse_file(a, &copy, source, mask, true)) && !composite(a, base, path, &copy))
        return false;
    base->offset = copy.offset;
    if (source) {
        FileImage* item = malloc(sizeof(*item));
        if (item) {
            *item = (FileImage){a->files, copy, source, mask, true};
            a->files = item;
        }
    }
    return true;
}
