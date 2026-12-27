#ifndef TENON_PORT_GEOMETRY_H
#define TENON_PORT_GEOMETRY_H
#include "visibility.h"

bool port_reserve(int n);
int port_count(void);
int port_emit(Corner vertex, int material, uint32_t tag);
uint32_t port_surface_tag(int object);
void port_face(int a, int b, int c);
Corner port_transform(Corner vertex);
void port_free_models(void);
void port_free_pages(void);
#endif
