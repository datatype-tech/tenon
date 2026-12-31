#ifndef TENON_VISIBILITY_H
#define TENON_VISIBILITY_H
#include "draw.h"

typedef struct {
    int a, b, c;
} Face;
typedef struct {
    Corner data;
    int material;
    /** Low 24 bits are Mesh.object_id, the high byte is the water slot.
     * Keep the existing 48-byte vertex stride on every backend. */
    uint32_t tag;
} Point;

int port_resolve(const Point* points, int used, const Face* triangles, int count, bool retained);
void port_forget_world(void);
#endif
