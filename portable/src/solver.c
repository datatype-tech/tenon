#include "body.h"
#include "physics/solver.h"

// Bind a solver to each live world. Generation-checked public handles prevent
// a late call to a released world reaching a different backend in the same slot.
typedef struct {
    const TenonWorldAPI* api;
    int64_t id, world;
    int mode;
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
        table[i] = (Binding){api, next_id + i, key, mode};
        next_id += WORLD_CAPACITY;
        return table[i].id;
    }
    return 0;
}

int64_t tenon_physics_open(double x, double y, double z) {
    return tenon_physics_open_backend(0, x, y, z);
}

int32_t tenon_physics_backend(int64_t id) {
    Binding* b = binding(id);
    return b ? b->mode : 0;
}

void tenon_physics_close(int64_t id) {
    Binding* b = binding(id);
    if (b) {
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
    return b && b->api->body->destroy(b->world, key);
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
    return b ? b->api->ray(b->world, x, y, z, dx, dy, dz, layer) : -1;
}

int64_t tenon_physics_hit(int64_t id) {
    Binding* b = binding(id);
    return b ? b->api->hit(b->world) : 0;
}
