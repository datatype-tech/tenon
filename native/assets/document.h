#ifndef TENON_GLTF_DOCUMENT_H
#define TENON_GLTF_DOCUMENT_H
#include "../gltf.h"
#include <cgltf.h>
#include <stdbool.h>
#include <math.h>
#include <stdlib.h>

typedef struct {
    cgltf_node* node;
    int parent;
    cgltf_float transform[16];
    size_t name_bytes;
} NodeRef;

typedef struct {
    int64_t id;
    struct Model* source;
    bool borrowed;
    cgltf_data* data;
    cgltf_buffer* expanded;
    NodeRef* nodes;
    int count;
    const cgltf_primitive* primitive;
    cgltf_float *positions, *normals, *uv, *uv1;
    size_t vertices, sparse_floats;
    float** sparse;
} Document;

static inline int gltf_uv_set(const cgltf_texture_view* view) {
    return view->has_transform && view->transform.has_texcoord ? view->transform.texcoord
                                                               : view->texcoord;
}
static inline const cgltf_texture_view* gltf_view(const cgltf_material* m, int slot) {
    const cgltf_pbr_metallic_roughness* p = &m->pbr_metallic_roughness;
    const cgltf_texture_view* views[] = {&p->base_color_texture, &p->metallic_roughness_texture,
                                         &m->emissive_texture, &m->normal_texture,
                                         &m->occlusion_texture};
    return views[slot];
}

Document* gltf_document(int64_t id);
bool gltf_layout_ok(const cgltf_data* data);
bool gltf_payload(const cgltf_data* data, const cgltf_buffer* buffer);
bool gltf_expand(Document* doc);
void gltf_clear_part(Document* doc);

static inline const NodeRef* gltf_node(int64_t id, int node) {
    const Document* doc = gltf_document(id);
    return doc && node >= 0 && node < doc->count ? doc->nodes + node : NULL;
}
#endif
