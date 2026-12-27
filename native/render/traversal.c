#include "../traversal.h"
#include "scene.h"
#include <math.h>
#include <float.h>
#include <stdlib.h>

int32_t tenon_traversal_begin(int64_t id) {
    Frame* f = rt_frame(id);
    if (!f || !f->compute || !f->triangles)
        return -1;
    if (!f->dirty)
        return 0;
    uint32_t n = 2 * f->triangles - 1;
    if (n > f->node_capacity) {
        TraversalNode* nodes = realloc(f->nodes, n * sizeof(*nodes));
        if (!nodes)
            return -1;
        f->nodes = nodes;
        f->node_capacity = n;
    }
    f->node_count = 0;
    return (int32_t)f->triangles;
}

double tenon_traversal_position(int64_t id, int32_t vertex, int32_t axis) {
    const Frame* f = rt_frame(id);
    if (!f || (uint32_t)vertex >= 3 * f->triangles || (uint32_t)axis >= 3)
        return NAN;
    const Vec4 p = f->vertices[vertex].position;
    return axis == 0 ? p.x : axis == 1 ? p.y : p.z;
}

int32_t tenon_traversal_node(int64_t id, int32_t index, int32_t skip, int32_t primitive, double x0,
                             double y0, double z0, double x1, double y1, double z1) {
    Frame* f = rt_frame(id);
    if (!f || !f->compute || !f->dirty || (uint32_t)index != f->node_count || skip <= index ||
        (uint32_t)skip > f->node_capacity || (uint32_t)skip >= 2 * f->triangles ||
        (uint32_t)primitive > f->triangles || ((primitive != 0) != (skip == index + 1)) ||
        !(x0 >= -FLT_MAX && y0 >= -FLT_MAX && z0 >= -FLT_MAX && x0 <= x1 && y0 <= y1 && z0 <= z1 &&
          x1 <= FLT_MAX && y1 <= FLT_MAX && z1 <= FLT_MAX))
        return 0;
    f->nodes[f->node_count++] =
        (TraversalNode){{x0, y0, z0}, (uint32_t)skip, {x1, y1, z1}, (uint32_t)primitive};
    return 1;
}
