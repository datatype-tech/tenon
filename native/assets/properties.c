#include "document.h"
#include <float.h>

int32_t tenon_gltf_materials(int64_t id) {
    const Document* d = gltf_document(id);
    return d ? (int)d->data->materials_count : -1;
}

double tenon_gltf_material(int64_t id, int32_t index, int32_t field) {
    const Document* d = gltf_document(id);
    if (index < 0 || index >= tenon_gltf_materials(id) || field < 0)
        return NAN;
    const cgltf_material* m = d->data->materials + index;
    const cgltf_pbr_metallic_roughness* pbr = &m->pbr_metallic_roughness;
    if (field < 3)
        return pbr->base_color_factor[field];
    if (field == 3)
        return pbr->metallic_factor;
    if (field == 4)
        return pbr->roughness_factor;
    if (field == 5)
        return m->has_transmission ? m->transmission.transmission_factor : 0;
    if (field == 6)
        return m->has_ior ? m->ior.ior : 1.5;
    if (field < 10) {
        float strength = m->has_emissive_strength ? m->emissive_strength.emissive_strength : 1;
        return m->emissive_factor[field - 7] * strength;
    }
    if (field < 13)
        return m->volume.attenuation_color[field - 10];
    if (field == 13) {
        if (!m->has_volume || m->volume.thickness_factor == 0 ||
            m->volume.attenuation_distance == FLT_MAX)
            return 0;
        return m->volume.thickness_factor > 0 && m->volume.attenuation_distance > 0
                   ? m->volume.attenuation_distance
                   : NAN;
    }
    return NAN;
}

double tenon_gltf_camera(int64_t id, int32_t node, int32_t field) {
    const NodeRef* ref = gltf_node(id, node);
    if (!ref || !ref->node->camera)
        return 0;
    const cgltf_camera* c = ref->node->camera;
    if (c->type == cgltf_camera_type_perspective) {
        const cgltf_camera_perspective* view = &c->data.perspective;
        switch (field) {
        case 0:
            return 1;
        case 1:
            return view->yfov;
        case 2:
            return view->znear;
        case 3:
            return view->has_zfar ? view->zfar : 1e6;
        default:
            return NAN;
        }
    }
    const cgltf_camera_orthographic* view = &c->data.orthographic;
    switch (field) {
    case 0:
        return 2;
    case 1:
        return view->ymag * 2;
    case 2:
        return view->znear;
    case 3:
        return view->zfar;
    default:
        return NAN;
    }
}

double tenon_gltf_light(int64_t id, int32_t node, int32_t field) {
    const NodeRef* ref = gltf_node(id, node);
    if (!ref || !ref->node->light)
        return 0;
    const cgltf_light* l = ref->node->light;
    switch (field) {
    case 0:
        return l->type;
    case 1:
    case 2:
    case 3:
        return l->color[field - 1] * l->intensity;
    case 4:
        return l->range > 0 ? l->range : 1e6;
    case 5:
        return l->spot_inner_cone_angle;
    case 6:
        return l->spot_outer_cone_angle;
    default:
        return NAN;
    }
}
