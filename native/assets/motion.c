#include "document.h"
#include "../motion.h"
#include <string.h>

static const cgltf_animation* animation(int64_t id, int clip) {
    const Document* doc = gltf_document(id);
    return doc && (unsigned)clip < doc->data->animations_count ? doc->data->animations + clip : NULL;
}

static int node_index(int64_t id, const cgltf_node* node) {
    const Document* doc = gltf_document(id);
    if (doc && node)
        for (int i = 0; i < doc->count; i++)
            if (doc->nodes[i].node == node)
                return i;
    return -1;
}

static int accessor_index(int64_t id, const cgltf_accessor* a) {
    return a ? (int)(a - gltf_document(id)->data->accessors) : -1;
}

int32_t tenon_motion_clips(int64_t id) {
    const Document* d = gltf_document(id);
    return d ? (int)d->data->animations_count : -1;
}

int32_t tenon_motion_name_byte(int64_t id, int32_t clip, int32_t node, int32_t target,
                              int32_t offset) {
    const cgltf_animation* a = animation(id,clip);
    const NodeRef* n = gltf_node(id,node);
    const cgltf_mesh* mesh = n ? n->node->mesh : NULL;
    const char* name = a ? a->name : NULL;
    if (mesh && (unsigned)target < mesh->target_names_count)
        name = mesh->target_names[target];
    return name && (unsigned)offset < strlen(name) ? (unsigned char)name[offset] : -1;
}

int32_t tenon_motion_tracks(int64_t id, int32_t clip) {
    const cgltf_animation* a = animation(id,clip);
    return a ? (int)a->channels_count : -1;
}

int32_t tenon_motion_track(int64_t id, int32_t clip, int32_t channel, int32_t field) {
    const cgltf_animation* a = animation(id,clip);
    if (!a || (unsigned)channel >= a->channels_count)
        return -1;
    const cgltf_animation_channel* c = a->channels + channel;
    if (!c->sampler)
        return -1;
    switch (field) {
    case 0: return node_index(id,c->target_node);
    case 1: return c->target_path;
    case 2: return c->sampler->interpolation;
    case 3: return accessor_index(id,c->sampler->input);
    case 4: return accessor_index(id,c->sampler->output);
    default: return -1;
    }
}

double tenon_motion_local(int64_t id, int32_t node, int32_t field) {
    const NodeRef* n = gltf_node(id,node);
    if (!n || (unsigned)field >= 11)
        return NAN;
    if (field < 3)
        return n->node->translation[field];
    if (field < 7)
        return n->node->rotation[field-3];
    if (field < 10)
        return n->node->scale[field-7];
    return n->node->has_matrix;
}

int32_t tenon_motion_joints(int64_t id, int32_t node) {
    const NodeRef* n = gltf_node(id,node);
    return n && n->node->skin ? (int)n->node->skin->joints_count : 0;
}

int32_t tenon_motion_joint(int64_t id, int32_t node, int32_t index) {
    const NodeRef* n = gltf_node(id,node);
    if (!n || index < 0 || index >= tenon_motion_joints(id,node))
        return -1;
    return node_index(id,n->node->skin->joints[index]);
}

int32_t tenon_motion_inverse_bind(int64_t id, int32_t node) {
    const NodeRef* n = gltf_node(id,node);
    return n && n->node->skin ? accessor_index(id,n->node->skin->inverse_bind_matrices) : -1;
}

int32_t tenon_motion_targets(int64_t id, int32_t node) {
    const NodeRef* n = gltf_node(id,node);
    const cgltf_mesh* mesh = n ? n->node->mesh : NULL;
    return mesh && mesh->primitives_count ? (int)mesh->primitives[0].targets_count : 0;
}

double tenon_motion_weight(int64_t id, int32_t node, int32_t target) {
    const NodeRef* n = gltf_node(id,node);
    if (!n || target < 0 || target >= tenon_motion_targets(id,node))
        return NAN;
    if ((unsigned)target < n->node->weights_count)
        return n->node->weights[target];
    const cgltf_mesh* mesh = n->node->mesh;
    return (unsigned)target < mesh->weights_count ? mesh->weights[target] : 0;
}

int32_t tenon_motion_attribute(int64_t id, int32_t node, int32_t part, int32_t target,
                               int32_t kind) {
    const NodeRef* n = gltf_node(id,node);
    if (!n || part < 0 || part >= tenon_gltf_parts(id,node))
        return -1;
    const cgltf_primitive* p = n->node->mesh->primitives + part;
    const cgltf_attribute_type types[] = {cgltf_attribute_type_position,cgltf_attribute_type_normal,
                                          cgltf_attribute_type_joints,cgltf_attribute_type_weights};
    if ((unsigned)kind >= 6)
        return -1;
    int set = kind >= 4;
    cgltf_attribute_type type = types[kind - set*2];
    if (target < 0)
        return accessor_index(id,cgltf_find_accessor(p,type,set));
    if ((unsigned)target >= p->targets_count)
        return -1;
    const cgltf_morph_target* t = p->targets + target;
    for (size_t i = 0; i < t->attributes_count; ++i)
        if (t->attributes[i].type == type && t->attributes[i].index == set)
            return accessor_index(id,t->attributes[i].data);
    return -1;
}

static const cgltf_accessor* accessor(int64_t id, int index) {
    const Document* d = gltf_document(id);
    return d && (unsigned)index < d->data->accessors_count ? d->data->accessors+index : NULL;
}

int32_t tenon_motion_count(int64_t id, int32_t index) {
    const cgltf_accessor* a = accessor(id,index);
    return a ? (int)a->count : -1;
}

int32_t tenon_motion_width(int64_t id, int32_t index) {
    const cgltf_accessor* a = accessor(id,index);
    return a ? (int)cgltf_num_components(a->type) : -1;
}

double tenon_motion_value(int64_t id, int32_t index, int32_t element, int32_t field) {
    const cgltf_accessor* a = accessor(id,index);
    float values[16] = {0};
    if (!a || (unsigned)element >= a->count || (unsigned)field >= cgltf_num_components(a->type))
        return NAN;
    if (!a->is_sparse)
        return cgltf_accessor_read_float(a,element,values,16) ? values[field] : NAN;
    /** cgltf's scalar reader rejects sparse accessors. Cache its decoded buffer
     * until this document is closed, including sparse morph targets. */
    Document* d = gltf_document(id);
    if (!d->sparse) {
        d->sparse = calloc(d->data->accessors_count,sizeof(float*));
        if (!d->sparse)
            return NAN;
    }
    size_t width = cgltf_num_components(a->type);
    if (!d->sparse[index]) {
        size_t n = a->count * width;
        if (n > 32000000 - d->sparse_floats)
            return NAN;
        float* decoded = malloc(n*sizeof(float));
        if (!decoded || cgltf_accessor_unpack_floats(a,decoded,n)!=n) {
            free(decoded);
            return NAN;
        }
        d->sparse_floats += n;
        d->sparse[index] = decoded;
    }
    return d->sparse[index][element*width+field];
}
