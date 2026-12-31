#include "slots.h"
#include <stdlib.h>
#include <string.h>

static Arena arena;
static Need* requests;
static uint32_t used, allocated, limit, paged, last_paged, last_revision, serial;
static bool valid;

void port_reset_resident(void) {
    used = limit = paged = 0;
}

void port_free_resident(void) {
    port_clear_slots(&arena);
    free(requests);
    requests = NULL;
    allocated = 0;
    valid = false;
    port_reset_resident();
}

bool port_record_pages(int first, int faces, uint32_t slots, uint32_t key) {
    if (!faces)
        return true;
    if (!slots)
        slots = PAGE_SLOTS;
    if (first < 0 || faces < 0 || (uint32_t)faces > MAX_TRIANGLES || slots > PAGE_SLOTS ||
        (limit && slots != limit) || (unsigned)first > MAX_TRIANGLES - (unsigned)faces)
        return false;
    uint32_t blocks = (faces + PAGE_FACES - 1) / PAGE_FACES;
    if (used + blocks > slots)
        return false;
    limit = slots;
    if (used + blocks > allocated) {
        uint32_t size = 64;
        while (size < used + blocks)
            size *= 2;
        Need* next = realloc(requests, size * sizeof(Need));
        if (!next)
            return false;
        allocated = size;
        requests = next;
    }
    paged += faces * 3;
    while (faces > 0) {
        int n = faces < PAGE_FACES ? faces : PAGE_FACES;
        requests[used++] = (Need){.face = first, .count = n * 3, .key = key++};
        faces -= n;
        first += n;
    }
    return true;
}

static void span(uint32_t at, uint32_t points) {
    if (!points)
        return;
    uint32_t first = at * sizeof(Point);
    uint32_t bytes = points * sizeof(Point);
    uint32_t n = arena.plan.count;
    PageSpan* last = n ? &arena.writes[n - 1] : NULL;
    if (last && last->start + last->bytes == first)
        last->bytes += bytes;
    else
        arena.writes[arena.plan.count++] = (PageSpan){first, bytes};
}

/** TVG vertices occupy stable slots. Append compact ordinary vertices, and
 * translate face indices only. BVH nodes, face IDs and CPU picking stay valid. */
static bool pack(const Point* input, uint32_t vertices, const Face* faces, uint32_t count) {
    if (paged > vertices ||
        !port_size_slots(&arena, used, limit, vertices, vertices - paged, count))
        return false;
    uint32_t cursor = 0;
    for (uint32_t i = 0; i < used; ++i) {
        Need* n = requests + i;
        if (n->face >= count || n->count / 3 > count - n->face)
            return false;
        uint32_t first = faces[n->face].a;
        if (first < cursor || first > vertices - n->count)
            return false;
        n->first = first;
        cursor = first + n->count;
    }
    port_pin_slots(&arena, requests, used, input);
    const uint32_t tail = arena.plan.capacity * PAGE_POINTS;
    uint32_t dst = tail;
    cursor = 0;
    for (uint32_t i = 0; i <= used; ++i) {
        uint32_t next = i == used ? vertices : requests[i].first;
        while (cursor < next) {
            arena.remap[cursor] = dst;
            arena.points[dst++] = input[cursor++];
        }
        if (i < used) {
            const Need n = requests[i];
            for (uint32_t k = 0; k < n.count; ++k)
                arena.remap[cursor++] = n.slot * PAGE_POINTS + k;
        }
    }
    for (uint32_t i = 0; i < count; ++i) {
        Face f = faces[i];
        if ((unsigned)f.a >= vertices || (unsigned)f.b >= vertices || (unsigned)f.c >= vertices)
            return false;
        arena.faces[i] = (Face){arena.remap[f.a], arena.remap[f.b], arena.remap[f.c]};
    }
    for (uint32_t i = 0; i < arena.plan.capacity; ++i)
        if (arena.slots[i].dirty)
            span(i * PAGE_POINTS, arena.slots[i].count);
    span(tail, dst - tail);
    return true;
}

const uint32_t* port_remap(void) {
    return used ? arena.remap : NULL;
}

bool port_schedule_pages(PortPacket* p, uint64_t binding) {
    p->pool = (PagePlan){0};
    /** A mixed packet also contains ordinary vertices. Clamp unused cache
     * slots before growing, even if that tail changed during this upload. */
    if (used && binding) {
        uint64_t reserved = (uint64_t)paged * sizeof(Point);
        if (p->bytes[1] < reserved || p->bytes[1] - reserved > binding)
            return false;
        uint64_t cap = (binding - (p->bytes[1] - reserved)) / (PAGE_POINTS * sizeof(Point));
        if (cap < used)
            return false;
        if (cap < limit)
            limit = (uint32_t)cap;
    }
    bool changed = !valid || p->geometry != last_revision || limit != arena.plan.budget ||
                   used != arena.plan.active || paged != last_paged;
    /** The CPU tree and packed vertex pool have independent revision
     * counters. Never patch over a remapped buffer or a missed upload. */
    bool patch = valid && !used && !last_paged && p->motion.previous &&
                 p->motion.previous == last_revision && p->geometry == last_revision + 1;
    p->motion.previous = patch ? serial : 0;
    last_paged = paged;
    last_revision = p->geometry;
    if (changed)
        ++serial;
    p->geometry = serial;
    if (!used) {
        if (arena.slots)
            port_clear_slots(&arena);
        valid = true;
        return true;
    }
    if (changed) {
        valid = false;
        if (!pack(p->input[1], p->bytes[1] / sizeof(Point), p->input[2],
                  p->bytes[2] / sizeof(Face)))
            return false;
        valid = true;
    }
    p->pool = arena.plan;
    if (!changed) {
        p->pool.hits = used;
        p->pool.count = p->pool.evictions = 0;
    }
    p->input[1] = arena.points;
    p->input[2] = arena.faces;
    p->bytes[1] += (arena.plan.capacity * PAGE_POINTS - paged) * sizeof(Point);
    return true;
}
