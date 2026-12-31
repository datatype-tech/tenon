#ifndef TENON_PHYSICS_SWEEP_H
#define TENON_PHYSICS_SWEEP_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Queries see a snapshot of the world. Both backends feed the same double
 * precision distance test so edge, tangent and initial-overlap rules agree. */
typedef struct {
    double center[3], delta[3], half[3], low[3], high[3];
    int32_t layer;
    int64_t ignore, hit;
    double normal[3], depth, time;
} TenonSweep;

void tenon_sweep_shared(int64_t world, TenonSweep* query);
void tenon_sweep_jolt(int64_t world, TenonSweep* query);
void tenon_sweep_candidate(TenonSweep* q, int64_t key, int shape, int moving,
                           const double* position, const double* rotation, const double* half);
#ifdef __cplusplus
}
#endif
#endif
