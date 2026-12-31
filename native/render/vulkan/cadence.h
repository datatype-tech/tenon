#ifndef TENON_CADENCE_H
#define TENON_CADENCE_H
#include <stdbool.h>
#include <stdint.h>

/** Choose a whole number of presentations for each real-frame pair. The measured interval
 * excludes delays inserted by the previous pair. Never request more than the driver allows. */
typedef struct {
    uint64_t mean;
    unsigned factor, proposed, streak;
    bool suspended, idle;
} FrameCadence;

static inline unsigned cadence_select(FrameCadence* c, unsigned limit, unsigned hz, uint64_t ns,
                                      bool reset) {
    if (limit < 2 || hz < 30 || hz > 1000)
        return 1;
    if (reset || !ns || ns > 250000000) {
        c->mean = c->streak = c->proposed = 0;
        c->factor = 2;
        return 2;
    }
    bool initial = c->mean == 0;
    c->mean = initial ? ns : (7 * c->mean + ns) / 8;
    uint64_t load = c->mean * hz;
    if (c->factor > limit)
        c->factor = limit;
    unsigned desired = (unsigned)((load + 999999999) / 1000000000);
    if (desired > limit)
        desired = limit;
    if (!initial) {
        /** Leave a five percent dead band on either side of an integral ratio. */
        if (desired > c->factor && load <= c->factor * UINT64_C(1000000000) + 50000000)
            desired = c->factor;
        if (desired < c->factor && load + 50000000 >= (c->factor - 1) * UINT64_C(1000000000))
            desired = c->factor;
    }
    if (desired != c->proposed) {
        c->proposed = desired;
        c->streak = 0;
    }
    if (initial || (desired != c->factor && ++c->streak >= 3)) {
        c->factor = desired;
        c->streak = 0;
    }
    return c->factor;
}

/** Share the same history rules across both Vulkan players.
 * @param suspended A menu, a paused simulation or a debug step needs only its real image.
 * @param reset In/out cut flag. The first active pair primes history after any skipped pair.
 * @return Presentation factor, including the real frame.
 */
static inline unsigned cadence_plan(FrameCadence* c, unsigned fixed, unsigned limit, unsigned hz,
                                    uint64_t elapsed, bool suspended, bool* reset) {
    if (suspended) {
        c->suspended = c->idle = true;
        return 1;
    }
    *reset |= c->suspended;
    c->suspended = false;
    unsigned factor = fixed ? fixed : cadence_select(c, limit, hz, elapsed, *reset);
    /** Rate-driven 1x must continue to collect timings without forcing the selector to 2x. */
    *reset |= c->idle;
    c->idle = factor == 1;
    return factor;
}

/** Reserve only the time still available in the target's display budget.
 * Slow frames introduce no additional debt. A discontinuity never schedules a long sleep. */
static inline uint64_t cadence_slot(unsigned factor, unsigned hz, uint64_t elapsed) {
    if (factor < 2 || !elapsed || elapsed >= 100000000)
        return 0;
    if (!hz)
        return elapsed / factor;
    uint64_t period = UINT64_C(1000000000) / hz;
    uint64_t budget = factor * period;
    if (elapsed >= budget)
        return 0;
    uint64_t remaining = (budget - elapsed) / (factor - 1);
    return remaining < period ? remaining : period;
}
#endif
