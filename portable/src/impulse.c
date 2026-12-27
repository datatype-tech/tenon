#include "contact.h"

// Body-space principal inverse inertia. A capsule consists of a cylinder
// and two hemispherical caps of the same density.
void port_mass(Body* b) {
    if (!b->inverse)
        return;
    const double* h = b->half;
    if (!b->shape) {
        for (int i = 0; i < 3; i++) {
            double a = h[(i + 1) % 3], d = h[(i + 2) % 3];
            b->inertia[i] = 3 * b->inverse / (a * a + d * d);
        }
        return;
    }
    double r = h[0], d = h[1] - r, f = d / (d + 2 * r / 3);
    double transverse =
        f * (r * r * 0.25 + d * d / 3) + (1 - f) * (0.4 * r * r + d * d + 0.75 * d * r);
    b->inertia[0] = b->inertia[2] = b->inverse / transverse;
    b->inertia[1] = b->inverse / ((0.4 + 0.1 * f) * r * r);
}

static PVec inertia(Body* b, PVec torque) {
    PVec localTorque = local(b, torque);
    for (int i = 0; i < 3; i++)
        localTorque.v[i] *= b->inertia[i];
    return rotate(b, localTorque);
}
static PVec speed(Body* b, PVec arm) {
    return plus(point(b->v), cross3(point(b->omega), arm));
}
static double effective(Body* b, PVec arm, PVec axis) {
    if (!b->inverse)
        return 0;
    PVec torque = cross3(arm, axis);
    return b->inverse + dot3(torque, inertia(b, torque));
}
static void apply(Body* b, PVec arm, PVec impulse) {
    if (!b->inverse)
        return;
    increment(b->v, times(impulse, b->inverse));
    increment(b->omega, inertia(b, cross3(arm, impulse)));
}
static void prepare(Contact* c) {
    Body* a = c->a;
    Body* b = c->b;
    c->distance = dot3(c->n, minus(point(a->p), point(b->p))) + fmax(0, c->depth - 0.00005);
    c->mu = sqrt(a->friction * b->friction);
    for (int i = 0; i < c->count; i++) {
        Constraint* pt = c->points + i;
        PVec u = minus(pt->p, point(a->p)), v = minus(pt->p, point(b->p));
        double approach = dot3(c->n, minus(speed(a, u), speed(b, v)));
        pt->target = approach < -0.55 ? -approach * fmax(a->restitution, b->restitution) : 0;
        pt->normal = 0;
        pt->friction = pv(0, 0, 0);
    }
}
static void constrain(Contact* c, Constraint* pt) {
    Body* a = c->a;
    Body* b = c->b;
    PVec u = minus(pt->p, point(a->p)), v = minus(pt->p, point(b->p)), n = c->n;
    double speedN = dot3(n, minus(speed(a, u), speed(b, v)));
    if (speedN >= pt->target && !pt->normal)
        return;
    // Accumulate only compressive impulses. A later pass may remove an
    // overestimate made before the other contacts in the stack were solved.
    double k = effective(a, u, n) + effective(b, v, n);
    double dj = fmax(-pt->normal, (pt->target - speedN) / k);
    pt->normal += dj;
    apply(a, u, times(n, dj));
    apply(b, v, times(n, -dj));
    if (!c->mu)
        return;
    PVec d = minus(speed(a, u), speed(b, v));
    PVec tangent = minus(d, times(n, dot3(d, n)));
    double length = sqrt(dot3(tangent, tangent));
    PVec impulse = pt->friction;
    if (length > 1e-12) {
        PVec t = times(tangent, 1 / length);
        impulse = minus(impulse, times(t, length / (effective(a, u, t) + effective(b, v, t))));
    }
    double limit = c->mu * pt->normal, magnitude = dot3(impulse, impulse);
    if (magnitude > limit * limit)
        impulse = times(impulse, limit / sqrt(magnitude));
    PVec delta = minus(impulse, pt->friction);
    pt->friction = impulse;
    apply(a, u, delta);
    apply(b, v, times(delta, -1));
}
static Previous* previous(Solver* solver, const Contact* c) {
    // A hash collision just discards the older estimate. Never reuse an
    // impulse when either body, the orientation or the time step changed.
    uint64_t i = (uint64_t)c->a->key * 3266489917u + (uint64_t)c->b->key * 2654435761u;
    return &solver->history[(i ^ (i >> 16)) % 512];
}
static void restore(Solver* solver, Contact* c) {
    Previous* last = previous(solver, c);
    if (last->a != c->a->key || last->b != c->b->key || last->frame + 1 != solver->frame ||
        dot3(last->n, c->n) < 0.985 || last->dt != solver->dt)
        return;
    unsigned taken = 0;
    for (int i = 0; i < c->count; i++) {
        Constraint* p = c->points + i;
        int near = -1;
        double best = 0.0025;
        for (int j = 0; j < last->count; j++) {
            if (taken & (1u << j))
                continue;
            PVec delta = minus(last->points[j].p, p->p);
            double d2 = dot3(delta, delta);
            if (d2 < best) {
                best = d2;
                near = j;
            }
        }
        if (near < 0)
            continue;
        Constraint* old = last->points + near;
        if (old->target > 0 || p->target > 0)
            continue;
        taken |= 1u << near;
        p->normal = old->normal;
        PVec f = minus(old->friction, times(c->n, dot3(old->friction, c->n)));
        p->friction = f;
        PVec impulse = plus(times(c->n, p->normal), p->friction);
        apply(c->a, minus(p->p, point(c->a->p)), impulse);
        apply(c->b, minus(p->p, point(c->b->p)), times(impulse, -1));
    }
}
static void store(Solver* solver, Contact* c) {
    Previous* last = previous(solver, c);
    last->frame = solver->frame;
    last->dt = solver->dt;
    last->a = c->a->key;
    last->b = c->b->key;
    last->n = c->n;
    last->count = c->count;
    memcpy(last->points, c->points, c->count * sizeof(Constraint));
}
void port_solve(Contact* pairs, int count, Solver* solver) {
    for (int i = 0; i < count; i++)
        prepare(pairs + i);
    for (int i = 0; i < count; i++)
        restore(solver, pairs + i);
    for (int sweep = 0; sweep < 10; sweep++)
        for (int i = 0; i < count; i++) {
            Contact* c = pairs + ((sweep & 1) ? count - 1 - i : i);
            for (int j = 0; j < c->count; j++)
                constrain(c, c->points + j);
        }
    for (int i = 0; i < count; i++)
        store(solver, pairs + i);
    // Split position correction from velocity to avoid energy injection.
    for (int sweep = 0; sweep < 4; sweep++)
        for (int i = 0; i < count; i++) {
            Contact* c = pairs + i;
            Body* a = c->a;
            Body* b = c->b;
            double distance = dot3(c->n, minus(point(a->p), point(b->p)));
            double s = 0.78 * fmax(0, c->distance - distance) / (a->inverse + b->inverse);
            increment(a->p, times(c->n, a->inverse * s));
            increment(b->p, times(c->n, -b->inverse * s));
        }
}
