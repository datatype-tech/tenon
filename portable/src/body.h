#ifndef TENON_PORTABLE_BODY_H
#define TENON_PORTABLE_BODY_H
#include "physics.h"
#include <math.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>

enum { WORLD_CAPACITY = 16, BODY_CAPACITY = 4096, PROBE_MIN = 24 };
typedef struct {
    int64_t key;
    struct TenonGround* ground;
    int shape, motion;
    bool supported, anchored;
    double p[3], q[4], v[3], omega[3], rotation[3][3];
    double half[3], extent[3], inertia[3], inverse, friction, restitution;
} Body;
typedef struct {
    int64_t id, hit, last, last_joint;
    struct JointBook* joints;
    int count;
    double gravity[3];
    Body* list;
    int capacity, recent;
    double rest;
    struct Scratch* scratch;
    struct ProbeTree* tree;
} Space;
Space* port_space(int64_t id);
Body* port_body(Space* w, int64_t key);
typedef void (*ProbeVisit)(Body*, void*);
void port_physics_query(Space* w, const double* start, const double* delta, const double* half,
                        int layer, const double* best, ProbeVisit visit, void* ctx);
void port_invalidate_probes(Space* w);
void port_probe_remove(Space* w, Body* at);
void port_orientation(Body* b);
int32_t port_step(int64_t id, double dt, int32_t n);
double port_ray(int64_t id, double x, double y, double z, double dx, double dy, double dz,
                int32_t layer);

static inline double length2(const double* v) {
    return v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
}
static inline bool valid3(double x, double y, double z) {
    return fabs(x) <= 1e6 && fabs(y) <= 1e6 && fabs(z) <= 1e6;
}
#endif
