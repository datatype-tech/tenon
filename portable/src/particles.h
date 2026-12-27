#ifndef TENON_PORTABLE_PARTICLES_H
#define TENON_PORTABLE_PARTICLES_H
#include "draw.h"

typedef struct {
    Volume volume;
    Vec4 bounds;
    int order;
} PortParticle;
extern PortParticle particles[MAX_VOLUMES];
extern int particle_count;
void port_particles_prepare(void);
void port_particles_draw(void);
#endif
