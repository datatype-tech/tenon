#ifndef TENON_PHYSICS_SOLVER_H
#define TENON_PHYSICS_SOLVER_H
#include "../physics.h"
#include "sweep.h"
#ifdef __cplusplus
extern "C" {
#endif
typedef struct {
    int64_t (*create)(int64_t, int32_t, int32_t, double, double, double, double, double, double,
                      double, double, double);
    int32_t (*destroy)(int64_t, int64_t);
    int32_t (*velocity)(int64_t, int64_t, double, double, double, double, double, double);
    int32_t (*impulse)(int64_t, int64_t, double, double, double);
    int32_t (*place)(int64_t, int64_t, double, double, double, double, double, double, double);
    double (*read)(int64_t, int64_t, int32_t);
} TenonBodyAPI;

typedef struct {
    const TenonBodyAPI* body;
    int64_t (*open)(double, double, double);
    void (*close)(int64_t);
    int32_t (*step)(int64_t, double, int32_t);
    double (*ray)(int64_t, double, double, double, double, double, double, int32_t);
    int64_t (*hit)(int64_t);
    void (*sweep)(int64_t, TenonSweep*);
} TenonWorldAPI;

extern const TenonWorldAPI tenon_shared_world;
extern const TenonWorldAPI tenon_jolt_world;
extern const TenonBodyAPI tenon_jolt_bodies;
#ifdef __cplusplus
}
#endif
#endif
