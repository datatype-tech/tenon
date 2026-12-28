#include "regions.h"
#include "atlas.h"
#include "../render/irradiance_file.h"
#include <stdlib.h>
#include <string.h>
#ifdef TENON_PORTABLE
#include "resources.h"
#else
#include <stdio.h>
#endif

static_assert(sizeof(IrradianceHeader) == 48 && sizeof(IrradianceCell) == 32, "TGI layout");

static bool load(Atlas* a, const void* data, size_t length, float weight) {
    IrradianceHeader h;
    if (length < sizeof h)
        return false;
    memcpy(&h, data, sizeof h);
    if (!valid_irradiance(&h))
        return false;
    uint32_t cells = h.width * h.height * h.depth;
    if (length != sizeof h + cells * sizeof(IrradianceCell) || 8 * cells > MAX_TEXELS - a->count)
        return false;
    const uint8_t* bytes = (const uint8_t*)data + sizeof h;
    for (uint32_t i = 0; i < cells; ++i) {
        const uint8_t* p = bytes + 32 * i;
        for (int lobe = 0; lobe < 6; ++lobe)
            if (p[lobe * 4 + 3] > 134)
                return false;
        if (p[27] || p[31])
            return false;
    }
    const uint32_t count = a->count + cells * 8;
    if (count > a->capacity) {
        uint32_t* pixels = realloc(a->pixels, count * sizeof(*pixels));
        if (!pixels)
            return false;
        a->pixels = pixels;
        a->capacity = count;
    }
    a->baked.layout = (Texture){a->count, h.width, h.height, h.depth};
    a->baked.origin = (Vec4){h.low[0], h.low[1], h.low[2], weight};
    a->baked.inverse =
        (Vec4){(h.width - 1) / (h.high[0] - h.low[0]), (h.height - 1) / (h.high[1] - h.low[1]),
               (h.depth - 1) / (h.high[2] - h.low[2]), 0};
    memcpy(a->pixels + a->count, bytes, cells * sizeof(IrradianceCell));
    a->count = count;
    return true;
}

int32_t tenon_texture_irradiance(int64_t id, const char* path, double weight) {
    Atlas* a = get_atlas(id);
    if (!a || !path || !*path || a->pending || a->baked.layout.width ||
        !(weight >= 0 && weight <= 1))
        return 0;
    int length = 0;
    const uint8_t* cached = region_data(path, &length);
    if (cached)
        return load(a, cached, (size_t)length, (float)weight);
#ifdef TENON_PORTABLE
    int size = 0;
    const uint8_t* data = port_asset(path, &size);
    return data && size > 0 && load(a, data, (size_t)size, (float)weight);
#else
    FILE* f = fopen(path, "rb");
    if (!f)
        return 0;
    long size = fseek(f, 0, SEEK_END) == 0 ? ftell(f) : -1;
    const long limit = sizeof(IrradianceHeader) + LIGHT_GRID_LIMIT * sizeof(IrradianceCell);
    void* data = size > 0 && size <= limit ? malloc((size_t)size) : NULL;
    bool ok = data && fseek(f, 0, SEEK_SET) == 0 &&
              fread(data, 1, (size_t)size, f) == (size_t)size &&
              load(a, data, (size_t)size, (float)weight);
    fclose(f);
    free(data);
    return ok;
#endif
}
