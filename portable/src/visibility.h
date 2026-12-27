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

typedef struct {
    const Point* points;
    const Varying* vertices;
    const Face* faces;
    int used, count;
} Pass;
void port_pass(Pass* pass, int* head, int bins, int* next, bool parallel);
void port_bands_close(void);
int port_resolve(const Point* points, int used, const Face* triangles, int count);
const Face* port_alpha(const Point* points, const Face* faces, int count);
void port_alpha_close(void);
void port_clear_order(void);
#endif
