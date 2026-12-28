#include "document.h"
#include <string.h>

// Check integer ranges and alignment before cgltf touches the buffer data.
static bool fits(const cgltf_buffer_view* v, size_t offset, size_t stride, size_t count,
                 size_t width, size_t alignment) {
    if (!v || !width || !alignment || stride < width || !count || offset > v->size ||
        (v->offset + offset) % alignment || stride % alignment || width > v->size - offset)
        return false;
    return count - 1 <= (v->size - offset - width) / stride;
}

static bool accessor_ok(const cgltf_accessor* a) {
    size_t size = cgltf_component_size(a->component_type);
    size_t width = cgltf_calc_size(a->type, a->component_type);
    if (!size || !width || !a->count || a->count > INT32_MAX)
        return false;
    if (a->buffer_view && !fits(a->buffer_view, a->offset, a->stride, a->count, width, size))
        return false;
    if (!a->is_sparse)
        return true;
    const cgltf_accessor_sparse* s = &a->sparse;
    size_t index = cgltf_component_size(s->indices_component_type);
    return s->count <= a->count &&
           fits(s->indices_buffer_view, s->indices_byte_offset, index, s->count, index, index) &&
           fits(s->values_buffer_view, s->values_byte_offset, a->stride, s->count, width, size);
}

static bool supported(const char* extension) {
    static const char* names[] = {"KHR_lights_punctual", "KHR_materials_ior",
                                  "KHR_materials_emissive_strength", "KHR_materials_transmission",
                                  "KHR_materials_volume",
                                  "KHR_mesh_quantization", "EXT_meshopt_compression",
                                  "KHR_meshopt_compression"};
    for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); ++i)
        if (!strcmp(names[i], extension))
            return true;
    return false;
}

bool gltf_layout_ok(const cgltf_data* d) {
    if (!d->asset.version || strcmp(d->asset.version, "2.0") || d->nodes_count > 65535 ||
        d->materials_count > 255)
        return false;
    for (size_t i = 0; i < d->materials_count; ++i) {
        if (!d->materials[i].has_volume)
            continue;
        const cgltf_volume* v = &d->materials[i].volume;
        if (!(v->thickness_factor >= 0 && v->attenuation_distance > 0))
            return false;
        for (unsigned k = 0; k < 3; ++k)
            if (!(v->attenuation_color[k] >= 0 && v->attenuation_color[k] <= 1))
                return false;
    }
    for (size_t i = 0; i < d->extensions_required_count; ++i)
        if (!supported(d->extensions_required[i]))
            return false;
    for (size_t i = 0; i < d->buffers_count; ++i) {
        const cgltf_buffer* b = d->buffers + i;
        if (!b->size || b->size > INT32_MAX)
            return false;
        if (!b->uri && i == 0 && d->bin && d->bin_size < b->size)
            return false;
        if (b->uri && !strncmp(b->uri, "data:", 5)) {
            const char* start = strchr(b->uri, ',');
            if (!start || strlen(start + 1) < ((uint64_t)b->size * 8 + 5) / 6)
                return false;
        }
    }
    for (size_t i = 0; i < d->buffer_views_count; ++i) {
        const cgltf_buffer_view* v = d->buffer_views + i;
        if (!v->buffer || v->offset > v->buffer->size || v->size > v->buffer->size - v->offset ||
            (!v->has_meshopt_compression && !gltf_payload(d, v->buffer)))
            return false;
    }
    for (size_t i = 0; i < d->accessors_count; ++i)
        if (!accessor_ok(d->accessors + i))
            return false;
    return true;
}
