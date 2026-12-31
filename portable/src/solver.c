#include "body.h"
#include "physics/solver.h"

/** Bind a solver to each live world. Generation-checked public handles prevent
 * a late call to a released world reaching a different backend in the same slot. */
typedef struct {
    const TenonWorldAPI* api;
    int64_t id, world;
    int mode;
    bool cast;
    TenonSweep sweep;
    TenonGround* draft;
} Binding;
static Binding table[WORLD_CAPACITY];
static int64_t next_id = WORLD_CAPACITY;

static Binding* binding(int64_t id) {
    Binding* entry = id > 0 ? table + id % WORLD_CAPACITY : NULL;
    return entry && entry->id == id ? entry : NULL;
}

int64_t tenon_physics_open_backend(int32_t mode, double x, double y, double z) {
    const TenonWorldAPI* api = &tenon_shared_world;
#ifdef TENON_WITH_JOLT
    if (!mode)
        mode = 2;
    if (mode == 2)
        api = &tenon_jolt_world;
#else
    if (!mode)
        mode = 1;
    if (mode == 2)
        return 0;
#endif
    if (mode != 1 && mode != 2)
        return 0;
    if (next_id > INT64_MAX - WORLD_CAPACITY)
        return 0;
    for (int i = 0; i < WORLD_CAPACITY; i++) {
        if (table[i].id)
            continue;
        int64_t key = api->open(x, y, z);
        if (!key)
            return 0;
        table[i] = (Binding){.api = api, .id = next_id + i, .world = key, .mode = mode};
        next_id += WORLD_CAPACITY;
        return table[i].id;
    }
    return 0;
}

int64_t tenon_physics_open(double x, double y, double z) {
    return tenon_physics_open_backend(0, x, y, z);
}

const TenonJointAPI* tenon_joints(int64_t id, int64_t* world) {
    Binding* b = binding(id);
    if (!b)
        return NULL;
    *world = b->world;
    return b->api->joints;
}

int32_t tenon_physics_backend(int64_t id) {
    Binding* b = binding(id);
    return b ? b->mode : 0;
}

TenonGround** tenon_ground_slot(int64_t id) {
    Binding* b = binding(id);
    return b ? &b->draft : NULL;
}

int64_t tenon_ground_attach(int64_t id, TenonGround* grid) {
    Binding* b = binding(id);
    return b ? b->api->ground(b->world, grid) : 0;
}

void tenon_physics_close(int64_t id) {
    Binding* b = binding(id);
    if (b) {
        free(b->draft);
        b->api->close(b->world);
        *b = (Binding){0};
    }
}

int32_t tenon_physics_step(int64_t id, double dt, int32_t steps) {
    Binding* b = binding(id);
    return b && b->api->step(b->world, dt, steps);
}

int64_t tenon_physics_create(int64_t id, int32_t shape, int32_t motion, double x, double y,
                             double z, double u, double v, double w, double mass, double friction,
                             double restitution) {
    Binding* b = binding(id);
    return b ? b->api->body->create(b->world, shape, motion, x, y, z, u, v, w, mass, friction,
                                    restitution)
             : 0;
}

int32_t tenon_physics_destroy(int64_t id, int64_t key) {
    Binding* b = binding(id);
    if (!b || !b->api->body->destroy(b->world, key))
        return 0;
    if (b->sweep.hit == key)
        b->sweep.hit = 0;
    return 1;
}

int32_t tenon_physics_velocity(int64_t id, int64_t key, double x, double y, double z, double ax,
                               double ay, double az) {
    Binding* b = binding(id);
    return b && b->api->body->velocity(b->world, key, x, y, z, ax, ay, az);
}

int32_t tenon_physics_impulse(int64_t id, int64_t key, double x, double y, double z) {
    Binding* b = binding(id);
    return b && b->api->body->impulse(b->world, key, x, y, z);
}

int32_t tenon_physics_place(int64_t id, int64_t key, double x, double y, double z, double qx,
                            double qy, double qz, double qw) {
    Binding* b = binding(id);
    return b && b->api->body->place(b->world, key, x, y, z, qx, qy, qz, qw);
}

double tenon_physics_read(int64_t id, int64_t key, int32_t field) {
    Binding* b = binding(id);
    return b ? b->api->body->read(b->world, key, field) : NAN;
}

double tenon_physics_ray(int64_t id, double x, double y, double z, double dx, double dy, double dz,
                         int32_t layer) {
    Binding* b = binding(id);
    if (b)
        b->cast = false;
    return b ? b->api->ray(b->world, x, y, z, dx, dy, dz, layer) : -1;
}

int64_t tenon_physics_hit(int64_t id) {
    Binding* b = binding(id);
    if (!b)
        return 0;
    return b->cast ? b->sweep.hit : b->api->hit(b->world);
}

double tenon_physics_sweep(int64_t id, double x, double y, double z, double dx, double dy,
                           double dz, double radius, double height, int32_t layer, int64_t ignore) {
    Binding* b = binding(id);
    if (!b)
        return -2;
    b->sweep = (TenonSweep){0};
    b->cast = true;
    if (!valid3(x, y, z) || !valid3(dx, dy, dz) ||
        !(radius >= 1e-4 && height >= 2 * radius && height <= 1e4) || layer < -1 || layer > 1 ||
        ignore < 0)
        return -2;
    TenonSweep* q = &b->sweep;
    *q = (TenonSweep){.center = {x, y + height * .5, z},
                      .delta = {dx, dy, dz},
                      .half = {radius, height * .5, radius},
                      .layer = layer,
                      .ignore = ignore,
                      .time = 1};
    for (int i = 0; i < 3; ++i) {
        double start = q->center[i], end = start + q->delta[i];
        q->low[i] = fmin(start, end) - q->half[i] - 1e-7;
        q->high[i] = fmax(start, end) + q->half[i] + 1e-7;
    }
    b->api->sweep(b->world, q);
    return q->hit ? q->time : -1;
}

double tenon_physics_contact(int64_t id, int32_t field) {
    Binding* b = binding(id);
    if (!b || !b->cast || !b->sweep.hit || (unsigned)field > 3)
        return 0;
    return field == 3 ? b->sweep.depth : b->sweep.normal[field];
}
