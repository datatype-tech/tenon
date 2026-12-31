#include "slots.h"
#include <stdlib.h>
#include <string.h>

void port_clear_slots(Arena* a) {
    free(a->slots);
    free(a->spare);
    free(a->buckets);
    free(a->writes);
    free(a->points);
    free(a->remap);
    free(a->faces);
    *a = (Arena){0};
}

/** Grow on demand. The budget is a ceiling, not a reservation. Keep a CPU
 * shadow for exact comparison and to repopulate a newly allocated GPU buffer. */
bool port_size_slots(Arena* a, uint32_t count, uint32_t limit, uint32_t vertices, uint32_t tail,
                     uint32_t faces) {
    if (!count || count > limit || limit > PAGE_SLOTS)
        return false;
    if (a->plan.capacity < count || a->plan.capacity > limit) {
        uint32_t size = 32;
        while (size < count + count / 2)
            size *= 2;
        if (size > limit)
            size = limit;
        uint32_t buckets = 1;
        while (buckets < size * 2)
            buckets *= 2;
        port_clear_slots(a);
        a->slots = calloc(size, sizeof(Slot));
        a->spare = malloc(size * sizeof(Slot*));
        a->buckets = malloc(buckets * sizeof(uint32_t));
        a->writes = malloc((size + 1) * sizeof(PageSpan));
        a->mask = buckets - 1;
        if (!a->slots || !a->spare || !a->writes || !a->buckets)
            goto fail;
        a->plan.capacity = size;
        a->plan.writes = a->writes;
    }
    const uint32_t end = a->plan.capacity * PAGE_POINTS + tail;
    if (end > a->end) {
        Point* points = realloc(a->points, end * sizeof(Point));
        if (!points)
            goto fail;
        memset(points + a->end, 0, (end - a->end) * sizeof(Point));
        a->end = end;
        a->points = points;
    }
    if (vertices > a->vertices) {
        free(a->remap);
        a->remap = malloc(vertices * sizeof(*a->remap));
        a->vertices = vertices;
    }
    if (faces > a->entries) {
        free(a->faces);
        a->faces = malloc(faces * sizeof(Face));
        a->entries = faces;
    }
    if (!a->remap || !a->faces)
        goto fail;
    a->plan.budget = limit;
    a->plan.active = count;
    a->plan.count = a->plan.hits = a->plan.evictions = 0;
    return true;
fail:
    port_clear_slots(a);
    return false;
}

static int oldest(const void* lhs, const void* rhs) {
    const Slot* a = *(Slot* const*)lhs;
    const Slot* b = *(Slot* const*)rhs;
    if (a->touch != b->touch)
        return a->touch < b->touch ? -1 : 1;
    return a < b ? -1 : a > b;
}

void port_pin_slots(Arena* a, Need* list, uint32_t count, const Point* source) {
    const uint64_t epoch = ++a->clock;
    memset(a->buckets, 0, (a->mask + 1) * sizeof(uint32_t));
    for (uint32_t i = 0; i < a->plan.capacity; ++i) {
        Slot* slot = a->slots + i;
        slot->dirty = false;
        if (!slot->count)
            continue;
        uint32_t* head = a->buckets + (slot->key & a->mask);
        slot->next = *head;
        *head = i + 1;
    }
    /** Pin the complete cut before taking any victim. A key is only a lookup
     * hint. Changes in object, material, transforms, UVs and winding matter. */
    for (uint32_t i = 0; i < count; ++i) {
        Need* need = list + i;
        need->slot = UINT32_MAX;
        for (uint32_t j = a->buckets[need->key & a->mask]; j; j = a->slots[j - 1].next) {
            Slot* s = a->slots + j - 1;
            if (s->touch == epoch || s->key != need->key || s->count != need->count)
                continue;
            const Point* cached = a->points + (j - 1) * PAGE_POINTS;
            if (memcmp(cached, source + need->first, need->count * sizeof(Point)))
                continue;
            s->touch = epoch;
            need->slot = j - 1;
            ++a->plan.hits;
            break;
        }
    }
    if (a->plan.hits == count)
        return;
    uint32_t free_count = 0;
    for (uint32_t i = 0; i < a->plan.capacity; ++i)
        if (a->slots[i].touch != epoch)
            a->spare[free_count++] = a->slots + i;
    qsort(a->spare, free_count, sizeof(Slot*), oldest);
    uint32_t victim = 0;
    for (uint32_t i = 0; i < count; ++i) {
        Need* need = list + i;
        if (need->slot != UINT32_MAX)
            continue;
        Slot* s = a->spare[victim++];
        if (s->count)
            ++a->plan.evictions;
        else
            ++a->plan.resident;
        *s = (Slot){need->key, need->count, 0, epoch, true};
        need->slot = (uint32_t)(s - a->slots);
        memcpy(a->points + need->slot * PAGE_POINTS, source + need->first,
               need->count * sizeof(Point));
    }
}
