#define CGLTF_IMPLEMENTATION
#include "document.h"
#include "model_cache.h"
#include <stdio.h>
#include <string.h>

#if defined(TENON_PORTABLE)
#include "resources.h"
#endif

// The packed buffers live for the lifetime of the player. cgltf requests
// either a complete document (zero size) or a minimum external buffer length.
static cgltf_result embedded_read(const cgltf_memory_options* memory, const cgltf_file_options* io,
                                  const char* path, cgltf_size* size, void** data) {
    int bytes = 0;
    const RegionFile* file = region_lookup(region_current(), path);
    model_dependency(memory->user_data, file);
    if (file) {
        bytes = (int)file->size;
        if (*size > (size_t)bytes)
            return cgltf_result_data_too_short;
        // A document may outlive the region from which it was opened.
        *data = memory->alloc_func ? memory->alloc_func(memory->user_data, bytes) : malloc(bytes);
        if (!*data)
            return cgltf_result_out_of_memory;
        memcpy(*data, file->data, bytes);
        *size = bytes;
        return cgltf_result_success;
    }
#ifdef TENON_PORTABLE
    *data = (void*)port_asset(path, &bytes);
    if (!*data)
        return cgltf_result_file_not_found;
    if (*size > (size_t)bytes)
        return cgltf_result_data_too_short;
    *size = bytes;
    return cgltf_result_success;
#else
    return cgltf_default_file_read(memory, io, path, size, data);
#endif
}
static void embedded_release(const cgltf_memory_options* memory, const cgltf_file_options* io,
                             void* data, cgltf_size size) {
#ifdef TENON_PORTABLE
    for (const PortAsset* it = port_index; it->name; ++it)
        if (it->length >= 0 && data == port_data + it->offset)
            return;
#endif
    cgltf_default_file_release(memory, io, data, size);
}

static Document current;
static int64_t next_id = 1;

Document* gltf_document(int64_t id) {
    return id > 0 && id == current.id ? &current : NULL;
}

static bool append_node(cgltf_node* n, int parent) {
    if (!n || (size_t)current.count >= current.data->nodes_count)
        return false;
    NodeRef* ref = &current.nodes[current.count++];
    ref->node = n;
    ref->parent = parent;
    ref->name_bytes = n->name ? strlen(n->name) : 0;
    cgltf_node_transform_local(n, ref->transform);
    for (int i = 0; i < 16; ++i)
        if (!isfinite(ref->transform[i]))
            return false;
    return true;
}

static bool flatten(void) {
    cgltf_data* d = current.data;
    current.nodes = calloc(d->nodes_count, sizeof(NodeRef));
    if (!current.nodes)
        return false;
    if (current.source)
        current.source->bytes += d->nodes_count * sizeof(NodeRef);
    cgltf_scene* scene = d->scene ? d->scene : (d->scenes_count ? d->scenes : NULL);
    if (scene) {
        for (size_t i = 0; i < scene->nodes_count; ++i)
            if (!append_node(scene->nodes[i], -1))
                return false;
    } else {
        for (size_t i = 0; i < d->nodes_count; ++i)
            if (!d->nodes[i].parent && !append_node(d->nodes + i, -1))
                return false;
    }
    for (int i = 0; i < current.count; ++i) {
        cgltf_node* n = current.nodes[i].node;
        for (size_t j = 0; j < n->children_count; ++j)
            if (!append_node(n->children[j], i))
                return false;
    }
    return current.count > 0;
}

void tenon_gltf_close(int64_t id) {
    if (!gltf_document(id))
        return;
    gltf_clear_part(&current);
    if (current.sparse) {
        for (size_t i=0; i<current.data->accessors_count; ++i)
            free(current.sparse[i]);
        free(current.sparse);
    }
    current.sparse = NULL;
    current.sparse_floats = 0;
    model_close(&current, true);
    current = (Document){0};
}

void model_dispose(Document* doc) {
    if (doc->data)
        cgltf_free(doc->data);
    free(doc->expanded);
    free(doc->nodes);
}

int64_t tenon_gltf_origin(int64_t id) {
    return gltf_document(id) && current.source && !current.source->transient
               ? current.source->origin : 0;
}

int64_t tenon_gltf_open(const char* path) {
    if (current.id || !path || !*path || next_id == INT64_MAX)
        return -1;
    cgltf_options options = {0};
    options.file.read = embedded_read;
    options.file.release = embedded_release;
    if (model_open(&current, &options, path)) {
        current.id = next_id++;
        return current.id;
    }
    cgltf_data* data = NULL;
    if (cgltf_parse_file(&options, path, &data) != cgltf_result_success) {
        model_close(&current, false);
        current = (Document){0};
        return -1;
    }
    current.id = next_id++;
    current.data = data;
    if (current.source)
        current.source->origin = current.id;
    if (!gltf_layout_ok(data) || cgltf_load_buffers(&options, data, path) != cgltf_result_success ||
        !gltf_expand(&current) || cgltf_validate(data) != cgltf_result_success || !flatten()) {
        model_close(&current, false);
        current = (Document){0};
        return -1;
    }
    return current.id;
}

int32_t tenon_gltf_nodes(int64_t id) {
    return gltf_document(id) ? current.count : -1;
}

int32_t tenon_gltf_parent(int64_t id, int32_t node) {
    const NodeRef* ref = gltf_node(id, node);
    return ref ? ref->parent : -2;
}

int32_t tenon_gltf_name_byte(int64_t id, int32_t node, int32_t offset) {
    const NodeRef* ref = gltf_node(id, node);
    if (!ref || offset < 0 || (size_t)offset >= ref->name_bytes)
        return -1;
    return (unsigned char)ref->node->name[offset];
}

double tenon_gltf_transform(int64_t id, int32_t node, int32_t element) {
    const NodeRef* ref = gltf_node(id, node);
    if (!ref || element < 0 || element >= 12)
        return NAN;
    return ref->transform[(element % 4) * 4 + element / 4];
}
