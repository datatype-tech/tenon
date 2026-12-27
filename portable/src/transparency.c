#include "visibility.h"

// Only translucent triangles need sorting. Opaque faces retain their batch
// order and a stable secondary key breaks depth ties on every platform.
typedef struct {
    float depth;
    int index;
} Entry;
static Entry* keys;
static Face* sorted;
static int size, slots;

void port_alpha_close(void) {
    free(keys);
    free(sorted);
    keys = NULL;
    sorted = NULL;
    size = slots = 0;
}

static int compare(const void* a, const void* b) {
    const Entry* x = a;
    const Entry* y = b;
    if (x->depth != y->depth)
        return x->depth < y->depth ? 1 : -1;
    return x->index - y->index;
}

const Face* port_alpha(const Point* points, const Face* faces, int count) {
    if (!view.blended || !count)
        return faces;
    if (count > size) {
        Face* data = realloc(sorted, count * sizeof(Face));
        if (!data)
            return NULL;
        sorted = data;
        size = count;
    }
    int n = 0;
    int pending = 0;
    for (int i = 0; i < count; ++i) {
        Face f = faces[i];
        const Point* p = &points[f.a];
        const Texture* t = view.paint[p->material].texture;
        if (p->water || !t || !(t->flags & MAP_BLEND)) {
            sorted[n++] = f;
            continue;
        }
        if (pending >= slots) {
            int capacity = low(count, high(128, slots * 2));
            Entry* data = realloc(keys, capacity * sizeof(Entry));
            if (!data)
                return NULL;
            keys = data;
            slots = capacity;
        }
        V3 sum = add(p->data.position, add(points[f.b].data.position, points[f.c].data.position));
        keys[pending++] = (Entry){dot(sum, view.forward), i};
    }
    view.transparent = pending;
    if (!pending)
        return faces;
    qsort(keys, pending, sizeof(Entry), compare);
    for (int i = 0; i < pending; ++i)
        sorted[n++] = faces[keys[i].index];
    return sorted;
}
