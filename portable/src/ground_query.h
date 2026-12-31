#ifndef TENON_PORTABLE_GROUND_QUERY_H
#define TENON_PORTABLE_GROUND_QUERY_H
#include "contact.h"
#include "physics/ground.h"

/** Counterclockwise corners as viewed from above. */
typedef struct {
    PVec p[3], n;
    double area;
} GroundFace;

typedef void (*GroundVisit)(const GroundFace*, void*);
void ground_scan(const TenonGround* g, PVec start, PVec travel, PVec half, GroundVisit visit,
                 void* data);
static inline bool ground_inside(const GroundFace* f, PVec p) {
    for (int i = 0; i < 3; ++i) {
        PVec edge = minus(f->p[(i + 1) % 3], f->p[i]);
        if (dot3(f->n, cross3(edge, minus(p, f->p[i]))) < -f->area * 1e-9)
            return false;
    }
    return true;
}
double ground_ray(const TenonGround* g, PVec source, PVec travel, double limit);
bool ground_contact(Contact* c);
double ground_toi(const Body* a, const TenonGround* g, double limit);
void ground_cast_hit(TenonSweep* q, int64_t key, PVec n, double depth, double t);
double ground_round_gap(const GroundFace* f, const Body* b, PVec center, PVec* n, PVec* witness);
double ground_box_time(const GroundFace* f, const Body* b, PVec velocity, double skin,
                       double limit);
void ground_box_patch(const GroundFace* f, const Body* b, Contact* c);
void ground_touch(Contact* c, PVec n, double depth, PVec p);
#endif
