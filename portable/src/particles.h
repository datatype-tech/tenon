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
extern Vec4 particle_group[MAX_VOLUMES / VOLUME_GROUP];
extern int smoke_count;
void port_particle_groups(void);
float port_optical(const Volume* v, V3 origin, V3 ray, float near_t, float far_t);
#endif
