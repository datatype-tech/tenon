#include "model_cache.h"

/** Address each shared primitive through the mesh table. A model made of
 * thousands of small parts must not scan every prior part on each lookup. */
typedef struct AttributeSet {
    cgltf_float *positions, *normals, *uv, *uv1;
    size_t vertices;
} AttributeSet;

void model_clear(Document* doc) {
    Model* m = doc->source;
    if (!m || !m->attributes)
        return;
    for (size_t i = 0; i < doc->data->meshes_count; ++i) {
        AttributeSet* a = m->attributes[i];
        if (!a)
            continue;
        for (size_t j = 0; j < doc->data->meshes[i].primitives_count; ++j) {
            free(a[j].positions);
            free(a[j].normals);
            free(a[j].uv);
            free(a[j].uv1);
        }
        free(a);
    }
    free(m->attributes);
}

bool model_select(Document* doc, const cgltf_mesh* mesh, int part) {
    Model* m = doc->source;
    if (!m || !m->attributes)
        return false;
    AttributeSet* a = m->attributes[mesh - doc->data->meshes];
    if (!a || !a[part].positions)
        return false;
    doc->primitive = mesh->primitives + part;
    doc->positions = a[part].positions;
    doc->normals = a[part].normals;
    doc->uv = a[part].uv;
    doc->uv1 = a[part].uv1;
    doc->vertices = a[part].vertices;
    doc->borrowed = true;
    if (m->owner->id == m->library)
        m->owner->reused_vertices += doc->vertices;
    return true;
}

void model_retain(Document* doc, const cgltf_mesh* mesh, int part) {
    Model* m = doc->source;
    if (!m || m->transient || m->owner->id != m->library)
        return;
    size_t i = mesh - doc->data->meshes;
    unsigned stride = 3 + (doc->normals ? 3 : 0) + (doc->uv ? 2 : 0) + (doc->uv1 ? 2 : 0);
    uint64_t charge = doc->vertices * stride * sizeof(float);
    uint64_t table = m->attributes ? 0 : (uint64_t)doc->data->meshes_count * sizeof(*m->attributes);
    uint64_t row = m->attributes && m->attributes[i]
                       ? 0
                       : (uint64_t)mesh->primitives_count * sizeof(AttributeSet);
    if (m->bytes + charge + table + row > m->owner->model_limit)
        return;
    if (table) {
        m->attributes = calloc(1, (size_t)table);
        if (!m->attributes)
            return;
        m->bytes += table;
    }
    if (row) {
        m->attributes[i] = calloc(1, (size_t)row);
        if (!m->attributes[i])
            return;
        m->bytes += row;
    }
    m->attributes[i][part] =
        (AttributeSet){doc->positions, doc->normals, doc->uv, doc->uv1, doc->vertices};
    m->bytes += charge;
    doc->borrowed = true;
}
