#include "model_cache.h"
#include <stddef.h>
#include <string.h>

/** Charge allocations made by cgltf, including the file copies and decoded
 * meshopt views. Keep cgltf's usual alignment on Wasm and desktop targets. */
typedef union {
    size_t bytes;
    max_align_t alignment;
} Prefix;
static void* allocate(void* opaque, size_t n) {
    if (n > SIZE_MAX - sizeof(Prefix))
        return NULL;
    Prefix* at = malloc(n + sizeof(Prefix));
    if (!at)
        return NULL;
    at->bytes = n + sizeof(Prefix);
    ((Model*)opaque)->bytes += at->bytes;
    return at + 1;
}
static void release(void* opaque, void* data) {
    if (data) {
        Prefix* at = (Prefix*)data - 1;
        ((Model*)opaque)->bytes -= at->bytes;
        free(at);
    }
}

/** Recording the main file alone would miss an independently evicted .bin.
 * RegionFile addresses are stable once the first block has been loaded. */
void model_dependency(Model* m, const RegionFile* part) {
    if (!m || m->transient)
        return;
    if (!part || !part->serial || m->owner != region_current() || m->library != m->owner->id) {
        m->transient = true;
        return;
    }
    if (m->count == m->capacity) {
        size_t cap = m->capacity ? m->capacity * 2 : 4;
        if (cap > REGION_FILES) {
            m->transient = true;
            return;
        }
        Dependency* list = allocate(m, cap * sizeof(*list));
        if (!list) {
            m->transient = true;
            return;
        }
        if (m->count)
            memcpy(list, m->files, m->count * sizeof(*list));
        release(m, m->files);
        m->capacity = cap;
        m->files = list;
    }
    m->files[m->count++] = (Dependency){part, part->serial};
}

static bool fresh(const Model* m) {
    if (m->transient || !m->count || m->owner->id != m->library)
        return false;
    for (size_t i = 0; i < m->count; i++) {
        const RegionFile* file = m->files[i].file;
        if (!file->data || file->serial != m->files[i].serial || file->loaded != file->size)
            return false;
    }
    return true;
}

static void take(Model* m) {
    Library* p = m->owner;
    *(m->older ? &m->older->newer : &p->oldest) = m->newer;
    *(m->newer ? &m->newer->older : &p->newest) = m->older;
    p->model_bytes -= m->bytes;
    m->newer = m->older = NULL;
}
static void evict(Model* m) {
    take(m);
    m->owner->removed++;
    model_close(&m->doc, false);
}
void region_drop_models(Library* p, uint64_t serial) {
    for (Model *m = p->oldest, *next; m; m = next) {
        next = m->newer;
        if (!serial) {
            evict(m);
            continue;
        }
        for (size_t i = 0; i < m->count; i++)
            if (m->files[i].serial == serial) {
                evict(m);
                break;
            }
    }
}

bool model_open(Document* doc, cgltf_options* options, const char* path) {
    Library* p = region_current();
    const RegionFile* file = p && p->model_limit ? region_lookup(p, path) : NULL;
    if (!file || !file->serial)
        return false;
    for (Model* m = p->newest; m; m = m->older) {
        if (m->files[0].file == file && fresh(m)) {
            p->hits++;
            p->saved += m->bytes;
            take(m);
            *doc = m->doc;
            return true;
        }
    }
    p->misses++;
    Model* m = calloc(1, sizeof(Model));
    if (m) {
        m->owner = p;
        m->library = p->id;
        m->bytes = sizeof(Model);
        doc->source = m;
        options->memory = (cgltf_memory_options){allocate, release, m};
    }
    return false;
}

void model_close(Document* doc, bool valid) {
    Model* m = doc->source;
    if (m && valid && fresh(m) && m->bytes <= m->owner->model_limit) {
        Library* p = m->owner;
        while (p->model_bytes + m->bytes > p->model_limit)
            evict(p->oldest);
        m->doc = *doc;
        m->older = p->newest;
        if (p->newest)
            p->newest->newer = m;
        else
            p->oldest = m;
        p->newest = m;
        p->model_bytes += m->bytes;
        return;
    }
    model_clear(doc);
    model_dispose(doc);
    if (m) {
        release(m, m->files);
        free(m);
    }
}
