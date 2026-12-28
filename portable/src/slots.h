#ifndef TENON_SLOTS_H
#define TENON_SLOTS_H
#include "resident.h"
#include "gpu.h"
#include "visibility.h"

typedef struct {
    uint32_t first, count, key, slot, face;
} Need;
typedef struct {
    uint32_t key, count, next;
    uint64_t touch;
    bool dirty;
} Slot;
typedef struct {
    PagePlan plan;
    PageSpan* writes;
    Point* points;
    Face* faces;
    uint32_t* remap;
    Slot* slots;
    Slot** spare;
    uint32_t *buckets, mask;
    uint32_t vertices, entries, end;
    uint64_t clock;
} Arena;

void port_clear_slots(Arena* a);
bool port_size_slots(Arena* a, uint32_t count, uint32_t limit, uint32_t vertices, uint32_t tail,
                     uint32_t faces);
void port_pin_slots(Arena* a, Need* list, uint32_t count, const Point* source);
#endif
