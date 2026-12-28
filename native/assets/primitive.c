#include "model_cache.h"

void gltf_clear_part(Document* doc) {
    if (!doc->borrowed) {
        free(doc->positions);
        free(doc->normals);
        free(doc->uv);
        free(doc->uv1);
    }
    doc->borrowed = false;
    doc->positions = doc->normals = doc->uv = doc->uv1 = NULL;
    doc->primitive = NULL;
    doc->vertices = 0;
}

int32_t tenon_gltf_parts(int64_t id, int32_t node) {
    const NodeRef* ref = gltf_node(id, node);
    if (!ref)
        return -1;
    return ref->node->mesh ? (int)ref->node->mesh->primitives_count : 0;
}

static cgltf_float* unpack(const cgltf_accessor* a, cgltf_type type) {
    if (!a || a->type != type || a->count > 3 * 524288)
        return NULL;
    size_t count = cgltf_num_components(type) * a->count;
    float* data = malloc(count * sizeof(*data));
    if (!data)
        return NULL;
    if (cgltf_accessor_unpack_floats(a, data, count) != count) {
        free(data);
        return NULL;
    }
    for (size_t i = 0; i < count; ++i) {
        if (!isfinite(data[i])) {
            free(data);
            return NULL;
        }
    }
    return data;
}

int32_t tenon_gltf_select_part(int64_t id, int32_t node, int32_t part) {
    Document* doc = gltf_document(id);
    if (!doc)
        return -1;
    gltf_clear_part(doc);
    if (part < 0 || part >= tenon_gltf_parts(id, node))
        return -1;
    const cgltf_mesh* mesh = doc->nodes[node].node->mesh;
    const cgltf_primitive* p = &mesh->primitives[part];
    if (p->has_draco_mesh_compression || p->type < cgltf_primitive_type_triangles ||
        p->type > cgltf_primitive_type_triangle_fan ||
        (p->indices &&
         (p->indices->is_sparse || !p->indices->buffer_view || p->indices->count > 3 * 524288)))
        return -1;
    if (model_select(doc, mesh, part))
        return 4 + (int)p->type - cgltf_primitive_type_triangles;
    const cgltf_accessor* pos = cgltf_find_accessor(p, cgltf_attribute_type_position, 0);
    const cgltf_accessor* normals = cgltf_find_accessor(p, cgltf_attribute_type_normal, 0);
    doc->positions = unpack(pos, cgltf_type_vec3);
    if (!doc->positions)
        return -1;
    if (normals) {
        doc->normals = unpack(normals, cgltf_type_vec3);
        if (!doc->normals || normals->count != pos->count) {
            gltf_clear_part(doc);
            return -1;
        }
    }
    const cgltf_accessor* uv = cgltf_find_accessor(p, cgltf_attribute_type_texcoord, 0);
    if (uv) {
        doc->uv = unpack(uv, cgltf_type_vec2);
        if (!doc->uv || uv->count != pos->count) {
            gltf_clear_part(doc);
            return -1;
        }
    }
    const cgltf_accessor* second = cgltf_find_accessor(p, cgltf_attribute_type_texcoord, 1);
    if (second) {
        doc->uv1 = unpack(second, cgltf_type_vec2);
        if (!doc->uv1 || second->count != pos->count) {
            gltf_clear_part(doc);
            return -1;
        }
    }
    if (p->material) {
        for (int k = 0; k < 5; ++k) {
            const cgltf_texture_view* view = gltf_view(p->material, k);
            if (!view->texture)
                continue;
            int key = gltf_uv_set(view);
            if (key < 0 || key > 1 || !(key ? doc->uv1 : doc->uv)) {
                gltf_clear_part(doc);
                return -1;
            }
        }
    }
    doc->primitive = p;
    doc->vertices = pos->count;
    model_retain(doc, mesh, part);
    return 4 + (int)p->type - cgltf_primitive_type_triangles;
}

int32_t tenon_gltf_part_material(int64_t id) {
    const Document* doc = gltf_document(id);
    if (!doc || !doc->primitive)
        return -1;
    const cgltf_material* m = doc->primitive->material;
    return m ? (int)(m - doc->data->materials) : (int)doc->data->materials_count;
}

int32_t tenon_gltf_vertices(int64_t id) {
    const Document* d = gltf_document(id);
    return d && d->primitive ? (int)d->vertices : -1;
}

double tenon_gltf_component(int64_t id, int32_t vertex, int32_t field) {
    const Document* d = gltf_document(id);
    if (!d || vertex < 0 || (size_t)vertex >= d->vertices || field < 0 || field >= 10)
        return NAN;
    if (field < 3)
        return d->positions[3 * vertex + field];
    if (field >= 8)
        return d->uv1 ? d->uv1[2 * vertex + field - 8] : 0;
    if (field >= 6)
        return d->uv ? d->uv[2 * vertex + field - 6] : 0;
    return d->normals ? d->normals[3 * vertex + field - 3] : 0;
}

int32_t tenon_gltf_indices(int64_t id) {
    const Document* d = gltf_document(id);
    if (!d || !d->primitive)
        return -1;
    const cgltf_accessor* indices = d->primitive->indices;
    return indices ? (int)indices->count : (int)d->vertices;
}

int32_t tenon_gltf_index(int64_t id, int32_t offset) {
    const Document* d = gltf_document(id);
    if (offset < 0 || offset >= tenon_gltf_indices(id))
        return -1;
    const cgltf_accessor* indices = d->primitive->indices;
    size_t i = indices ? cgltf_accessor_read_index(indices, (size_t)offset) : (size_t)offset;
    return i < d->vertices ? (int)i : -1;
}
