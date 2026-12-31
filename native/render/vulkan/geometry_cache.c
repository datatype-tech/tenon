#include "geometry.h"
#include <stdlib.h>
#include <string.h>

static size_t position_bytes(uint32_t count) {
    return (size_t)count * 9 * sizeof(float);
}

static void discard(Gpu* g, GeometryEntry* e) {
    geometry_release(&g->d, &e->blas);
    free(e->xyz);
    *e = (GeometryEntry){0};
    ++g->stats.evicted;
}

void geometry_destroy(Gpu* g) {
    GeometryCache* c = g->geometry;
    if (!c)
        return;
    for (unsigned i = 0; i < GEOMETRY_SLOTS; ++i)
        discard(g, c->entries + i);
    free(c->positions);
    free(c);
    g->geometry = NULL;
}

uint64_t geometry_bytes(const Gpu* g) {
    uint64_t size = g->blas.storage.size;
    if (g->geometry)
        for (unsigned i = 0; i < GEOMETRY_SLOTS; ++i)
            size += g->geometry->entries[i].blas.storage.size;
    return size;
}

static uint64_t budget(void) {
    const char* text = getenv("TENON_BLAS_CACHE_MIB");
    if (text && *text) {
        char* end = NULL;
        unsigned long value = strtoul(text, &end, 10);
        if (!*end && value <= 1024)
            return value << 20;
    }
    return 24u << 20;
}

/** Keep newly inactive objects under the cache budget. Both device memory and the
 * exact host position copy count against the limit. Leave extra room on busy heaps. */
void geometry_trim(Gpu* g, const Frame* f) {
    GeometryCache* c = g->geometry;
    if (!c)
        return;
    uint64_t keep = c->budget;
    if (f->pressure.budget) {
        uint64_t headroom = tv_left(f->pressure.budget, f->pressure.usage) / 8;
        if (keep > headroom)
            keep = headroom;
    }
    uint64_t used = 0;
    for (unsigned i = 0; i < GEOMETRY_SLOTS; ++i) {
        const GeometryEntry* e = c->entries + i;
        if (e->last != c->epoch)
            used += e->blas.storage.size + position_bytes(e->count);
    }
    while (used > keep) {
        GeometryEntry* old = NULL;
        for (unsigned i = 0; i < GEOMETRY_SLOTS; ++i) {
            GeometryEntry* e = c->entries + i;
            if (e->count && e->last != c->epoch && (!old || e->last < old->last))
                old = e;
        }
        if (!old)
            break;
        used -= old->blas.storage.size + position_bytes(old->count);
        discard(g, old);
    }
    g->stats.inactive = used;
}

/** Start large objects on their own boundary. Coalesce adjacent small objects. */
static unsigned partition(const Frame* f, GeometrySpan* spans, unsigned minimum) {
    unsigned n = 0, first = 0, i = 0;
    while (i < f->triangles) {
        unsigned end = i + 1;
        float id = f->vertices[3 * i].normal.w;
        while (end < f->triangles && end - i < LARGE_GROUP && f->vertices[3 * end].normal.w == id)
            ++end;
        if (i > first && (i - first >= minimum || end - i >= minimum || end - first > LARGE_GROUP)) {
            if (n + 1 >= MAX_GROUPS)
                return 0;
            spans[n++] = (GeometrySpan){first, i - first, 0};
            first = i;
        }
        i = end;
    }
    spans[n++] = (GeometrySpan){first, i - first, 0};
    return n;
}

/** Sample a few coordinates to narrow the candidates. Only a full byte comparison of
 * all position triples permits reuse. Attributes and previous positions live separately. */
static uint64_t pack(float* xyz, const Vertex* src, unsigned count) {
    for (unsigned i = 0; i < count * 3; ++i)
        memcpy(xyz + 3 * i, &src[i].position, 3 * sizeof(float));
    uint64_t key = count;
    for (unsigned i = 0, stride = count * 3 / 13 + 1; i < count * 3; i += stride) {
        uint64_t xy;
        uint32_t z;
        memcpy(&xy, xyz + 3 * i, sizeof(xy));
        memcpy(&z, xyz + 3 * i + 2, sizeof(z));
        key = (key ^ xy ^ z) * UINT64_C(1099511628211);
    }
    return key;
}

static bool select_group(Gpu* g, const Frame* f, GeometrySpan* span) {
    GeometryCache* c = g->geometry;
    uint64_t key = pack(c->positions, f->vertices + 3 * span->first, span->count);
    size_t bytes = position_bytes(span->count);
    GeometryEntry* slot = NULL;
    for (unsigned i = 0; i < GEOMETRY_SLOTS; ++i) {
        GeometryEntry* e = c->entries + i;
        if (e->count == span->count && e->key == key && !memcmp(e->xyz, c->positions, bytes)) {
            e->last = c->epoch;
            span->slot = i;
            ++g->stats.reused;
            g->stats.reused_faces += span->count;
            return true;
        }
        if (e->last + 1 < c->epoch && (!slot || e->last < slot->last))
            slot = e;
    }
    if (!slot)
        return false;
    if (slot->count)
        discard(g, slot);
    slot->xyz = malloc(bytes);
    if (!slot->xyz)
        return false;
    memcpy(slot->xyz, c->positions, bytes);
    slot->count = span->count;
    slot->key = key;
    slot->last = c->epoch;
    span->slot = (uint32_t)(slot - c->entries);
    ++g->stats.built;
    g->stats.built_faces += span->count;
    return true;
}

bool geometry_plan(Gpu* g, const Frame* f, bool* same) {
    if (!g->geometry) {
        g->geometry = calloc(1, sizeof(*g->geometry));
        if (!g->geometry)
            return false;
        g->geometry->budget = budget();
        g->geometry->epoch = 1;
    }
    GeometryCache* c = g->geometry;
    GeometrySpan spans[MAX_GROUPS];
    unsigned n = 0;
    for (unsigned group = 512; !n && group <= LARGE_GROUP; group *= 2)
        n = partition(f, spans, group);
    if (!n || n > g->d.accel.maxInstanceCount || ++c->epoch == 0)
        return false;
    size_t bytes = position_bytes(f->triangles < LARGE_GROUP ? f->triangles : LARGE_GROUP);
    if (bytes > c->capacity) {
        float* p = realloc(c->positions, bytes);
        if (!p)
            return false;
        c->positions = p;
        c->capacity = bytes;
    }
    g->stats.instances = n;
    *same = n == c->count && g->tlas.handle;
    for (unsigned i = 0; i < n; ++i) {
        if (!select_group(g, f, &spans[i]))
            return false;
        if (c->active[i].slot != spans[i].slot || c->active[i].first != spans[i].first)
            *same = false;
    }
    memcpy(c->active, spans, n * sizeof(*spans));
    c->count = n;
    return true;
}
