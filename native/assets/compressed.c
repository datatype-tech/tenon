#include "model_cache.h"
#include <meshoptimizer.h>

enum { EXPANSION_LIMIT = 256 * 1024 * 1024 };

/** An omitted fallback buffer can describe the decoded layout. Every actual
 * payload (including the compressed stream itself) still needs backing bytes. */
bool gltf_payload(const cgltf_data* d, const cgltf_buffer* b) {
    return b && (b->uri || (d->buffers == b && d->bin && b->size <= d->bin_size));
}

static bool valid(const cgltf_data* data, const cgltf_buffer_view* view) {
    const cgltf_meshopt_compression* m = &view->meshopt_compression;
    if (!gltf_payload(data, m->buffer) || !m->buffer->data || !m->count || !m->size ||
        m->offset > m->buffer->size || m->size > m->buffer->size - m->offset || !m->stride ||
        (view->stride && view->stride != m->stride) || view->size % m->stride ||
        view->size / m->stride != m->count)
        return false;
    if (m->mode != cgltf_meshopt_compression_mode_attributes)
        return (m->stride == 2 || m->stride == 4) &&
               m->filter == cgltf_meshopt_compression_filter_none &&
               (m->mode == cgltf_meshopt_compression_mode_indices ||
                (m->mode == cgltf_meshopt_compression_mode_triangles && m->count % 3 == 0));
    if (m->stride > 256 || m->stride % 4)
        return false;
    switch (m->filter) {
    case cgltf_meshopt_compression_filter_none:
    case cgltf_meshopt_compression_filter_exponential:
        return true;
    case cgltf_meshopt_compression_filter_octahedral:
        return m->stride == 4 || m->stride == 8;
    case cgltf_meshopt_compression_filter_quaternion:
        return m->stride == 8;
    case cgltf_meshopt_compression_filter_color:
        return m->is_khr && (m->stride == 4 || m->stride == 8);
    default:
        return false;
    }
}

static bool decode(void* dst, const cgltf_meshopt_compression* m) {
    const unsigned char* src = (const unsigned char*)m->buffer->data + m->offset;
    if (m->mode == cgltf_meshopt_compression_mode_triangles)
        return !meshopt_decodeIndexBuffer(dst, m->count, m->stride, src, m->size);
    if (m->mode == cgltf_meshopt_compression_mode_indices)
        return !meshopt_decodeIndexSequence(dst, m->count, m->stride, src, m->size);
    if (!m->is_khr && meshopt_decodeVertexVersion(src, m->size) != 0)
        return false;
    if (meshopt_decodeVertexBuffer(dst, m->count, m->stride, src, m->size))
        return false;
    switch (m->filter) {
    case cgltf_meshopt_compression_filter_octahedral:
        meshopt_decodeFilterOct(dst, m->count, m->stride);
        break;
    case cgltf_meshopt_compression_filter_quaternion:
        meshopt_decodeFilterQuat(dst, m->count, m->stride);
        break;
    case cgltf_meshopt_compression_filter_exponential:
        meshopt_decodeFilterExp(dst, m->count, m->stride);
        break;
    case cgltf_meshopt_compression_filter_color:
        meshopt_decodeFilterColor(dst, m->count, m->stride);
        break;
    default:
        break;
    }
    return true;
}

bool gltf_expand(Document* doc) {
    cgltf_data* d = doc->data;
    size_t total = 0, count = 0;
    for (size_t i = 0; i < d->buffer_views_count; ++i) {
        const cgltf_buffer_view* view = d->buffer_views + i;
        if (!view->has_meshopt_compression)
            continue;
        if (view->size > EXPANSION_LIMIT - total || !valid(d, view))
            return false;
        total += view->size;
        ++count;
    }
    if (!count)
        return true;
    doc->expanded = calloc(count, sizeof(cgltf_buffer));
    if (!doc->expanded)
        return false;
    if (doc->source)
        doc->source->bytes += count * sizeof(cgltf_buffer);
    cgltf_buffer* buffer = doc->expanded;
    for (size_t i = 0; i < d->buffer_views_count; ++i) {
        cgltf_buffer_view* view = d->buffer_views + i;
        if (!view->has_meshopt_compression)
            continue;
        /** cgltf owns view->data even on partial failure. A separate buffer
         * descriptor makes its index validator read decoded bytes as well. */
        view->data = d->memory.alloc_func(d->memory.user_data, view->size);
        if (!view->data || !decode(view->data, &view->meshopt_compression))
            return false;
        buffer->data = view->data;
        buffer->size = view->size;
        view->offset = 0;
        view->buffer = buffer++;
        view->has_meshopt_compression = false;
    }
    return true;
}
