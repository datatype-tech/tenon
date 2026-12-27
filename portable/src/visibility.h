#ifndef TENON_VISIBILITY_H
#define TENON_VISIBILITY_H
#include "draw.h"

typedef struct {
    int a, b, c;
} Face;
typedef struct {
    Corner data;
    int material, water;
} Point;

int port_resolve(const Point* points, int used, const Face* triangles, int count);
void port_forget_world(void);
#endif
