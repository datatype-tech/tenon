#include "contact.h"
static Space worlds[WORLD_CAPACITY];
static int64_t serial = 1, body_id = 1;

Space* port_space(int64_t id) {
    return id > 0 && worlds[id % WORLD_CAPACITY].id == id ? worlds + id % WORLD_CAPACITY : NULL;
}
static Body* find(Space* w, int64_t key) {
    if (w && key > 0)
        for (int i = 0; i < w->count; ++i)
            if (w->list[i].key == key)
                return w->list + i;
    return NULL;
}

int64_t tenon_physics_open(double x, double y, double z) {
    if (!valid3(x, y, z))
        return 0;
    for (int i = 0; i < WORLD_CAPACITY; ++i) {
        if (worlds[i].id)
            continue;
        worlds[i] = (Space){.id = serial++ * WORLD_CAPACITY + i, .gravity = {x, y, z}};
        return worlds[i].id;
    }
    return 0;
}
void tenon_physics_close(int64_t id) {
    Space* w = port_space(id);
    if (!w)
        return;
    free(w->scratch);
    free(w->list);
    *w = (Space){0};
}

void port_orientation(Body* b) {
    double x = b->q[0], y = b->q[1], z = b->q[2], w = b->q[3];
    double m[3][3] = {{1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)},
                      {2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)},
                      {2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)}};
    memcpy(b->rotation, m, sizeof(m));
    for (int i = 0; i < 3; ++i) {
        if (b->shape)
            b->extent[i] = b->half[0] + fabs(m[i][1]) * (b->half[1] - b->half[0]);
        else
            b->extent[i] = fabs(m[i][0]) * b->half[0] + fabs(m[i][1]) * b->half[1] +
                           fabs(m[i][2]) * b->half[2];
    }
}
int64_t tenon_physics_create(int64_t id, int32_t shape, int32_t motion, double x, double y,
                             double z, double u, double v, double w, double mass, double friction,
                             double restitution) {
    Space* space = port_space(id);
    if (!space || space->count == BODY_CAPACITY || (unsigned)shape > 2 || (unsigned)motion > 2 ||
        !valid3(x, y, z) ||
        !(u >= 0.0001 && u <= 1e4 && friction >= 0 && friction <= 10 && restitution >= 0 &&
          restitution <= 1) ||
        (motion == 1 && !(mass >= 1e-6 && mass <= 1e8)) ||
        (shape != 1 && !(v >= 0.0001 && v <= 1e4)) || (!shape && !(w >= 0.0001 && w <= 1e4)))
        return 0;
    if (space->count == space->capacity) {
        int n = space->capacity ? 2 * space->capacity : 16;
        Body* list = realloc(space->list, n * sizeof(Body));
        if (!list)
            return 0;
        space->list = list;
        space->capacity = n;
    }
    Body* b = space->list + space->count++;
    *b = (Body){.key = body_id++,
                .shape = shape,
                .motion = motion,
                .p = {x, y, z},
                .q = {0, 0, 0, 1},
                .half = {shape ? u : u / 2, shape ? u + (shape == 2 ? v / 2 : 0) : v / 2,
                         shape ? u : w / 2},
                .inverse = motion == 1 ? 1 / mass : 0,
                .friction = friction,
                .restitution = restitution};
    space->rest = 0;
    port_mass(b);
    port_orientation(b);
    return b->key;
}
int32_t tenon_physics_destroy(int64_t id, int64_t key) {
    Space* w = port_space(id);
    Body* b = find(w, key);
    if (!b)
        return 0;
    if (w->hit == key)
        w->hit = 0;
    *b = w->list[--w->count];
    w->rest = 0;
    return 1;
}
int32_t tenon_physics_velocity(int64_t id, int64_t key, double x, double y, double z, double ax,
                               double ay, double az) {
    Body* b = find(port_space(id), key);
    if (!b || !b->motion || !valid3(x, y, z) || !valid3(ax, ay, az))
        return 0;
    double v[] = {x, y, z}, a[] = {ax, ay, az};
    memcpy(b->v, v, sizeof(v));
    memcpy(b->omega, a, sizeof(a));
    port_space(id)->rest = 0;
    return 1;
}
int32_t tenon_physics_impulse(int64_t id, int64_t key, double x, double y, double z) {
    Body* b = find(port_space(id), key);
    if (!b || b->motion != 1 || !valid3(x, y, z))
        return 0;
    double v[] = {x, y, z};
    for (int i = 0; i < 3; ++i)
        b->v[i] += v[i] * b->inverse;
    port_space(id)->rest = 0;
    return 1;
}
int32_t tenon_physics_place(int64_t id, int64_t key, double x, double y, double z, double qx,
                            double qy, double qz, double qw) {
    Body* b = find(port_space(id), key);
    double q[] = {qx, qy, qz, qw}, p[] = {x, y, z};
    if (!b || !valid3(x, y, z) || !(fabs(length2(q) + qw * qw - 1) < 1e-4))
        return 0;
    memcpy(b->p, p, sizeof(p));
    double size = sqrt(length2(q) + qw * qw);
    for (int i = 0; i < 4; ++i)
        b->q[i] = q[i] / size;
    port_orientation(b);
    port_space(id)->rest = 0;
    return 1;
}
double tenon_physics_read(int64_t id, int64_t key, int32_t k) {
    Body* b = find(port_space(id), key);
    if (!b || (unsigned)k > 12)
        return NAN;
    if (k < 3)
        return b->p[k];
    if (k < 7)
        return b->q[k - 3];
    return k < 10 ? b->v[k - 7] : b->omega[k - 10];
}
int64_t tenon_physics_hit(int64_t id) {
    Space* w = port_space(id);
    return w ? w->hit : 0;
}
