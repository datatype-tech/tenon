#ifndef TENON_PHYSICS_GROUND_H
#define TENON_PHYSICS_GROUND_H
#include "sweep.h"
#ifdef __cplusplus
extern "C" {
#endif

/** Immutable collision samples with a horizontal orthonormal basis. Doubles
 * follow the header in a single allocation owned by the static body. */
typedef struct TenonGround {
    int cells, count;
    double origin[3], extent[3];
    double ux, uz, vx, vz, dx, dz;
    double friction, bounce;
    double* y;
} TenonGround;

TenonGround** tenon_ground_slot(int64_t id);
int64_t tenon_ground_attach(int64_t id, TenonGround* grid);
int64_t tenon_ground_jolt(int64_t id, TenonGround* grid);
int64_t tenon_ground_shared(int64_t id, TenonGround* grid);
void tenon_ground_cast(TenonSweep* q, int64_t key, const TenonGround* grid);
#ifdef __cplusplus
}
#endif
#endif
