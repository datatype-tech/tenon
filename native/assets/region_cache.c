#include "regions.h"
#include <stdlib.h>

static bool reserve(Library* p, RegionFile* f) {
    while (p->used + f->size > p->budget) {
        RegionFile* oldest = NULL;
        for (unsigned i = 0; i < p->count; ++i) {
            RegionFile* item = p->assets + i;
            if (item->data && item->pin != p->epoch && (!oldest || item->touch < oldest->touch))
                oldest = item;
        }
        if (!oldest)
            return false;
        region_drop_models(p, oldest->serial);
        free(oldest->data);
        oldest->data = NULL;
        oldest->loaded = 0;
        p->used -= oldest->size;
        p->evicted++;
    }
    /** A reload gets a new identity, even if malloc returns the same address. */
    static uint64_t serial = 1;
    f->serial = serial ? serial++ : 0;
    f->data = malloc(f->size);
    if (!f->data)
        return false;
    p->used += f->size;
    return true;
}

/** Read the next budgeted blocks for the pinned group. Unpinned files remain deferred. */
int region_load(Library* p, Region* g) {
    bool ready = true;
    for (unsigned i = 0; i < g->count; ++i) {
        RegionFile* f = p->assets + g->files[i];
        if (f->pin != p->epoch) {
            ready = false;
            continue;
        }
        /** Overlapping requests share a read attempt, including delayed Web responses. */
        if (f->visited == p->epoch) {
            if (f->loaded < f->size)
                ready = false;
            continue;
        }
        f->visited = p->epoch;
        f->touch = ++p->clock;
        while (f->loaded < f->size && p->spent < p->rate) {
            if (!f->data && !reserve(p, f))
                return -1;
            unsigned n = f->size - f->loaded;
            if (n > REGION_BLOCK)
                n = REGION_BLOCK;
            ++p->spent;
            int status = region_block(f, n);
            if (status < 0)
                return -1;
            if (!status)
                break;
            f->loaded += n;
            p->read += n;
        }
        if (f->loaded < f->size) {
            ready = false;
            p->pending++;
        }
    }
    return ready ? 1 : 0;
}
