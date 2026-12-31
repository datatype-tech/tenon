/** Adapters between the Bid ABI and the isolated preview's synchronous Wasm imports. */
#include <stdint.h>
#define HOST(name) __attribute__((import_module("tenon"), import_name(name)))
HOST("worldRedraw") extern int32_t world_redraw(void);
HOST("worldStart") extern int64_t world_start(const char* path, int32_t authored, int32_t count);
HOST("worldMatch") extern int32_t world_match(int64_t id, int64_t parent, const char* name,
                                            const char* kind, int32_t enabled);
HOST("worldField") extern double world_field(int32_t field);
HOST("worldSelect") extern int32_t world_select(int64_t id, const char* name, const char* kind);
HOST("worldMatrix") extern void world_matrix(const double* data);
HOST("worldNode") extern void world_node(int64_t parent, const char* owner, int32_t material, int32_t enabled,
                                        int32_t visible, double x, double y, double z);
HOST("worldFinish") extern void world_finish(int32_t ok);

int32_t tenon_world_redraw(void) {
    return world_redraw();
}

int64_t tenon_world_start(const char* path, int32_t authored, int32_t count) {
    return world_start(path, authored, count);
}

int32_t tenon_world_match(int64_t id, int64_t parent, const char* name, const char* kind,
                           int32_t enabled) {
    return world_match(id, parent, name, kind, enabled);
}

double tenon_world_field(int32_t field) {
    return world_field(field);
}

int32_t tenon_world_select(int64_t id, const char* name, const char* kind) {
    return world_select(id, name, kind);
}

int32_t tenon_world_matrix(double a, double b, double c, double d, double e, double f, double g,
                            double h, double i, double j, double k, double l) {
    const double row[] = {a, b, c, d, e, f, g, h, i, j, k, l};
    world_matrix(row);
    return 1;
}

int32_t tenon_world_node(int64_t parent, const char* owner, int32_t material, int32_t enabled, int32_t visible,
                          double x, double y, double z) {
    world_node(parent, owner, material, enabled, visible, x, y, z);
    return 1;
}

int32_t tenon_world_finish(int32_t ok) {
    world_finish(ok);
    return 1;
}
