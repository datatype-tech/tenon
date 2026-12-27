#ifndef TENON_PROJECTION_H
#define TENON_PROJECTION_H
#include "scene.h"
#include <math.h>

// Primitive vertices carry local distances in world units. Project every
// corner on the dominant face so horizontal surfaces retain both UV axes.
// Imported meshes supply their own UVs and do not carry MAP_PROJECT.
static inline void project_primitive(Vec4 points[3], const Texture* maps, float scale) {
    if (!maps)
        return;
    for (int slot = 0; slot < MAP_COUNT; slot++) {
        if (!(maps[slot].flags & MAP_PROJECT))
            continue;
        Vec4 a = points[0], b = points[1], c = points[2];
        float ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
        float vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
        float x = fabsf(uy * vz - uz * vy), y = fabsf(uz * vx - ux * vz);
        float z = fabsf(ux * vy - uy * vx);
        for (int i = 0; i < 3; ++i) {
            Vec4 p = points[i];
            float u = x > z && x > y ? p.z : p.x;
            float v = y >= x && y > z ? p.z : -p.y;
            points[i] = (Vec4){u * scale, v * scale, 0, 0};
        }
        break;
    }
}
#endif
