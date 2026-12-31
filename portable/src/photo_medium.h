#ifndef TENON_PORT_PHOTO_MEDIUM_H
#define TENON_PORT_PHOTO_MEDIUM_H
#include "particles.h"
#include "photo_scene.h"

/** @return Segment transmission. A null source selects smoke-only shadow rays. */
float photo_medium(PhotoRay ray, V3* source);
static inline V3 photo_volume(PhotoRay ray, V3 incoming) {
    if (!particle_count)
        return incoming;
    V3 source;
    float transmission = photo_medium(ray, &source);
    return add(source, scale(incoming, transmission));
}
#endif
