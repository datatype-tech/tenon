#ifndef TENON_PORTABLE_CONTACT_H
#define TENON_PORTABLE_CONTACT_H
#include "body.h"

typedef struct {
    double v[3];
} PVec;

static inline PVec pv(double x, double y, double z) {
    return (PVec){{x, y, z}};
}
static inline PVec point(const double* p) {
    return pv(p[0], p[1], p[2]);
}
static inline PVec column(const Body* b, int i) {
    return pv(b->rotation[0][i], b->rotation[1][i], b->rotation[2][i]);
}
static inline PVec times(PVec a, double s) {
    return pv(a.v[0] * s, a.v[1] * s, a.v[2] * s);
}
static inline PVec plus(PVec a, PVec b) {
    return pv(a.v[0] + b.v[0], a.v[1] + b.v[1], a.v[2] + b.v[2]);
}
static inline PVec minus(PVec a, PVec b) {
    return plus(a, times(b, -1));
}
static inline void increment(double* p, PVec d) {
    for (int i = 0; i < 3; i++)
        p[i] += d.v[i];
}
static inline double dot3(PVec a, PVec b) {
    return a.v[0] * b.v[0] + a.v[1] * b.v[1] + a.v[2] * b.v[2];
}
static inline PVec cross3(PVec a, PVec b) {
    return pv(a.v[1] * b.v[2] - a.v[2] * b.v[1], a.v[2] * b.v[0] - a.v[0] * b.v[2],
              a.v[0] * b.v[1] - a.v[1] * b.v[0]);
}
static inline PVec local(const Body* b, PVec x) {
    return pv(dot3(x, column(b, 0)), dot3(x, column(b, 1)), dot3(x, column(b, 2)));
}
static inline PVec rotate(const Body* b, PVec x) {
    return plus(plus(times(column(b, 0), x.v[0]), times(column(b, 1), x.v[1])),
                times(column(b, 2), x.v[2]));
}
static inline PVec port_tensor(const Body* b, PVec torque) {
    PVec localTorque = local(b, torque);
    for (int i = 0; i < 3; i++)
        localTorque.v[i] *= b->inertia[i];
    return rotate(b, localTorque);
}
static inline double bound(double v, double lo, double hi) {
    return fmin(hi, fmax(lo, v));
}
static inline PVec middle(PVec a, PVec b) {
    return times(plus(a, b), 0.5);
}

typedef struct {
    PVec p, friction;
    double normal, target;
} Constraint;
enum { MANIFOLD = 8 };
typedef struct {
    Body *a, *b;
    /** The normal always points from b to a. A positive impulse separates them. */
    PVec n;
    double depth, distance, mu;
    int count;
    Constraint points[MANIFOLD];
} Contact;

void port_capsule_pair(Contact* c);
bool port_capsule_face(Contact* c, PVec center, PVec d, PVec x, PVec n);
void port_segments(PVec a, PVec u, PVec b, PVec v, PVec* x, PVec* y);
bool port_box_contact(Contact* c);
double port_box_radius(const Body* b, PVec n);
PVec port_box_axis(const Body* a, const Body* b, int i);
double port_round_gap(const Body* a, const Body* b, PVec delta, PVec* normal);
double port_sweep(Space* w, double limit);
bool port_round_contact(Contact* c);
void port_mass(Body* b);
typedef struct {
    int64_t a, b;
    unsigned frame;
    int count;
    PVec n;
    double dt;
    Constraint points[MANIFOLD];
} Previous;
typedef struct {
    unsigned frame;
    double dt;
    Previous history[512];
} Solver;
void port_solve(Contact* pairs, int count, Solver* solver);
#endif
