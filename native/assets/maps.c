#include "document.h"
#include "atlas.h"
#include <string.h>

static bool data_uri(Atlas* a, Texture* out, const char* uri, bool srgb) {
    const char* start = strstr(uri, ";base64,");
    if (!start)
        return false;
    start += 8;
    size_t len = strlen(start);
    if (len < 4 || len % 4 != 0 || len > INT32_MAX)
        return false;
    size_t bytes = len / 4 * 3 - (start[len - 1] == '=') - (start[len - 2] == '=');
    cgltf_options options = {0};
    void* data = NULL;
    if (cgltf_load_buffer_base64(&options, bytes, start, &data) != cgltf_result_success)
        return false;
    bool ok = decode_image(a, out, NULL, data, (int)bytes, srgb);
    free(data);
    return ok;
}

static bool image(Atlas* a, Texture* out, const cgltf_image* src, const char* filename, bool srgb) {
    if (src->buffer_view) {
        const cgltf_buffer_view* v = src->buffer_view;
        const uint8_t* bytes = cgltf_buffer_view_data(v);
        return bytes && v->size <= INT32_MAX &&
               decode_image(a, out, NULL, bytes, (int)v->size, srgb);
    }
    const char* uri = src->uri;
    if (!uri || !uri[0])
        return false;
    if (strncmp(uri, "data:", 5) == 0)
        return data_uri(a, out, uri, srgb);
    if (strstr(uri, "://") || *uri == '/')
        return false;
    const char* last = strrchr(filename, '/');
    size_t prefix = last ? (size_t)(last + 1 - filename) : 0;
    char* path = malloc(prefix + strlen(uri) + 1);
    if (!path)
        return false;
    memcpy(path, filename, prefix);
    strcpy(path + prefix, uri);
    size_t decoded = cgltf_decode_uri(path + prefix);
    bool ok = decoded == strlen(path + prefix) && decode_image(a, out, path, NULL, 0, srgb);
    free(path);
    return ok;
}

static uint32_t wrap(cgltf_wrap_mode mode) {
    return mode == cgltf_wrap_mode_clamp_to_edge     ? 1
           : mode == cgltf_wrap_mode_mirrored_repeat ? 2
                                                     : 0;
}

static bool collect(Atlas* a, const cgltf_data* doc, const char* filename, Texture* cache,
                    int32_t first) {
    for (size_t i = 0; i < doc->materials_count; ++i) {
        const cgltf_material* m = doc->materials + i;
        bool second = false;
        for (int k = 0; k < MAP_COUNT; ++k) {
            const cgltf_texture_view* view = gltf_view(m, k);
            const cgltf_texture* tex = view->texture;
            if (!tex)
                continue;
            int coords = gltf_uv_set(view);
            if (!tex->image || coords < 0 || coords > 1)
                return false;
            bool srgb = k == 0 || k == 2;
            Texture* src = cache + (tex->image - doc->images) * 2 + srgb;
            if (!src->width && !image(a, src, tex->image, filename, srgb))
                return false;
            Texture* target = &a->maps[first + i][k];
            *target = *src;
            const cgltf_sampler* sampler = tex->sampler;
            if (sampler) {
                target->flags = wrap(sampler->wrap_s) | (wrap(sampler->wrap_t) << 2);
                if (sampler->mag_filter == cgltf_filter_type_nearest)
                    target->flags |= 16;
            }
            if (coords) {
                target->flags |= MAP_UV1;
                second = true;
            }
            if (view->has_transform) {
                cgltf_texture_transform t = view->transform;
                for (int j = 0; j < 2; ++j)
                    if (!(fabsf(t.offset[j]) <= 1e6f && fabsf(t.scale[j]) <= 1e6f))
                        return false;
                if (!isfinite(t.rotation))
                    return false;
                Mapping* op = &a->mapping[first + i][k];
                op->uv = (Vec4){t.offset[0], t.offset[1], t.scale[0], t.scale[1]};
                op->rotation_mask = (Vec4){cosf(t.rotation), sinf(t.rotation), 0, 0};
                target->flags |= MAP_TRANSFORM;
            }
            if (k >= 3) {
                float amount = view->scale;
                if (!(amount >= 0 && amount <= (k == 3 ? 32 : 1)))
                    return false;
                target->flags |= 32u | ((uint32_t)(amount * 1024 + 0.5f) << 8);
            }
        }
        if (second)
            a->maps[first + i][0].flags |= MAP_SECONDARY;
        if (m->alpha_mode == cgltf_alpha_mode_mask || m->alpha_mode == cgltf_alpha_mode_blend) {
            bool blend = m->alpha_mode == cgltf_alpha_mode_blend;
            float value = m->pbr_metallic_roughness.base_color_factor[3];
            if (!(value >= 0 && value <= 1 &&
                  (blend || (m->alpha_cutoff >= 0 && isfinite(m->alpha_cutoff)))))
                return false;
            a->maps[first + i][0].flags |= blend ? MAP_BLEND : MAP_MASK;
            Vec4* mask = &a->mapping[first + i][0].rotation_mask;
            mask->z = blend ? 0 : m->alpha_cutoff;
            mask->w = value;
        }
    }
    return true;
}

int32_t tenon_texture_read_gltf(int64_t atlas, int64_t document, const char* file, int32_t first) {
    Atlas* a = get_atlas(atlas);
    const Document* d = gltf_document(document);
    if (!a || !d || !file || (uint32_t)first >= MAX_MATERIALS ||
        d->data->materials_count > (size_t)(MAX_MATERIALS - first))
        return 0;
    Texture* cache = calloc(d->data->images_count * 2 + 1, sizeof(Texture));
    if (!cache)
        return 0;
    bool ok = collect(a, d->data, file, cache, first);
    free(cache);
    return ok;
}
