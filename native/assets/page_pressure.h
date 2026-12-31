#ifndef TENON_PAGE_PRESSURE_H
#define TENON_PAGE_PRESSURE_H
#include <stdint.h>

/** One sample belongs to one renderer. The portable player owns one scene,
 * whereas SDK tools may keep several independent GPU and CPU frames open. */
typedef struct {
    uint64_t binding, fixed, ordinary, reclaimable, budget, usage;
    uint32_t samples, target, cap, next, stable, seen;
} TvPressure;

enum { TV_SLOT_BYTES = 6144, TV_MAX_SLOTS = 16384 };

static inline uint64_t tv_left(uint64_t size, uint64_t used) {
    return size > used ? size - used : 0;
}

static inline void tv_measure(TvPressure* p, uint64_t binding, uint64_t total, uint64_t vertices,
                              uint64_t pool) {
    p->binding = binding;
    p->fixed = tv_left(total, pool);
    p->ordinary = tv_left(vertices, pool);
    p->reclaimable = pool;
    ++p->samples;
}

/** A heap estimate is advisory. Allow a small fraction of the headroom for
 * refinements and leave room for BVHs, new textures, staging and other users.
 * Count our current vertices once so allocating the pool does not halve it. */
static inline uint32_t tv_admit(TvPressure* p, uint32_t kib) {
    uint64_t bound = (uint64_t)TV_MAX_SLOTS * TV_SLOT_BYTES;
    if (p->binding) {
        uint64_t bytes = tv_left(p->binding, p->ordinary);
        if (bound > bytes)
            bound = bytes;
    }
    if (kib) {
        uint64_t bytes = tv_left((uint64_t)kib * 1024, p->fixed);
        if (bound > bytes)
            bound = bytes;
    }
    if (p->budget) {
        uint64_t free = tv_left(p->budget, p->usage);
        uint64_t bytes = free / 8 + p->reclaimable / 8;
        if (bound > bytes)
            bound = bytes;
    }
    uint32_t slots = (uint32_t)(bound / TV_SLOT_BYTES);
    if (!slots)
        slots = 1;
    /** Shrink immediately. Require sustained room before regrowing. Repeated
     * queries during the same draw cannot advance the recovery counter. */
    if (!p->cap || p->target != kib || slots <= p->cap) {
        p->cap = slots;
        p->target = kib;
        p->stable = 0;
    } else if (p->seen != p->samples) {
        if (!p->stable || slots < p->next)
            p->next = slots;
        if (++p->stable >= 30) {
            p->cap = p->next;
            p->stable = 0;
        }
    }
    p->seen = p->samples;
    return p->cap;
}

#ifdef TENON_PORTABLE
extern TvPressure port_pressure;
#endif
#endif
