#include "velocity.h"

/** Track unambiguous objects when streaming a page changes vertex counts.
 * Collisions, repeated tags and edited meshes use camera motion alone. */
enum { RUNS = 4096 };
typedef struct {
    uint32_t tag;
    int start[2], count[2];
} Run;

static void index_spans(Run* slots, const Point* vertices, int n, int side) {
    int end;
    for (int first = 0; first < n; first = end) {
        uint32_t tag = vertices[first].tag;
        end = first + 1;
        while (end < n && vertices[end].tag == tag)
            ++end;
        if (!(tag & 0xffffffu))
            continue;
        unsigned key = (tag * 2654435769u) >> 20;
        Run* r = &slots[key];
        if (!r->tag)
            r->tag = tag;
        if (r->tag != tag || r->count[side]) {
            r->count[side] = -1;
            continue;
        }
        r->start[side] = first;
        r->count[side] = end - first;
    }
}

static bool matches(const Point* a, const Point* b, int n) {
    for (int i = 0; i < n; ++i) {
        V3 delta = sub(a[i].data.position, b[i].data.position);
        if (a[i].material != b[i].material ||
            memcmp(&a[i].data.u, &b[i].data.u, 4 * sizeof(float)) || !(dot(delta, delta) <= .5625f))
            return false;
    }
    return true;
}

/** Build a bounded index only after a vertex-count change. Each group is compared once. */
void velocity_match(const Point* prior, int before, const Point* current, int count) {
    Run slots[RUNS] = {0};
    index_spans(slots, prior, before, 0);
    index_spans(slots, current, count, 1);
    for (int i = 0; i < RUNS; ++i) {
        const Run* r = slots + i;
        int n = r->count[0];
        if (n <= 0 || n != r->count[1])
            continue;
        const Point* old = prior + r->start[0];
        const Point* now = current + r->start[1];
        if (memcmp(old, now, (size_t)n * sizeof(Point)) && matches(old, now, n))
            velocity_span(old, current, r->start[1], n);
    }
}
