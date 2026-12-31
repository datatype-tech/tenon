#include "../render.h"
#include "projection.h"

/** A primitive is submitted contiguously and uses a single material. Cache only verified spans.
 * A collision evicts one cache entry. Appending a triangle or clearing the scene invalidates it.
 */
static const BindingRange* locate(Frame* f, int32_t object) {
    BindingRange* hit =
        &f->bindings.cache[(unsigned)object % (sizeof(f->bindings.cache) / sizeof(*hit))];
    if (hit->revision == f->revision && hit->triangles == f->triangles && hit->object == object)
        return hit;
    BindingRange range = {.revision = f->revision, .triangles = f->triangles, .object = object};
    for (uint32_t i = 0; i < f->triangles; ++i) {
        const Vertex* v = f->vertices + 3 * i;
        if (v->normal.w != object)
            continue;
        if (!range.count)
            range.first = i;
        if (range.first + range.count != i ||
            v->position.w != f->vertices[3 * range.first].position.w)
            return NULL;
        ++range.count;
    }
    if (!range.count)
        return NULL;
    *hit = range;
    return hit;
}

/** Merge touching spans and repeated edits before touching the device buffer. */
static void mark(BindingChanges* changes, const BindingRange* run) {
    if (changes->count > BINDING_SPANS)
        return;
    BindingSpan next = {run->first, run->first + run->count};
    uint32_t kept = 0;
    for (uint32_t i = 0; i < changes->count; ++i) {
        const BindingSpan span = changes->spans[i];
        if (span.end < next.first || span.first > next.end) {
            changes->spans[kept++] = span;
            continue;
        }
        if (span.first < next.first)
            next.first = span.first;
        if (span.end > next.end)
            next.end = span.end;
    }
    if (kept < BINDING_SPANS)
        changes->spans[kept] = next;
    changes->count = kept + 1;
}

/** Count each visible material once regardless of the number of objects sharing the slot. */
static void refresh_usage(Frame* f) {
    f->scene.transmissive = 0;
    f->masked = f->blended = false;
    for (uint32_t i = 0; i < f->material_count; ++i) {
        if (!f->used[i])
            continue;
        const Material* m = &f->scene.materials[i];
        f->scene.transmissive += m->surface.x > 0 && m->color.w < 1;
        f->masked |= (m->maps[0].flags & MAP_ALPHA) != 0;
        f->blended |= (m->maps[0].flags & MAP_BLEND) != 0;
    }
}

int32_t tenon_rt_rebind(int64_t id, int32_t object, int32_t material) {
    Frame* f = rt_frame(id);
    if (!f || object <= 0 || object > 16777215 || (uint32_t)material >= f->material_count)
        return 0;
    const BindingRange* run = locate(f, object);
    if (!run)
        return 0;
    Vertex* v = f->vertices + 3 * run->first;
    const uint32_t old = (uint32_t)v->position.w;
    if (old == (uint32_t)material)
        return 1;
    if (old >= f->material_count || f->used[old] < run->count ||
        !compatible_uv(&f->scene.materials[old], &f->scene.materials[material]))
        return 0;
    for (uint32_t i = 0; i < 3 * run->count; ++i)
        v[i].position.w = (float)material;
    f->used[old] -= run->count;
    f->used[material] += run->count;
    if (!f->used[old] || f->used[material] == run->count)
        refresh_usage(f);
    mark(&f->bindings, run);
    ++f->shading;
    return 1;
}
