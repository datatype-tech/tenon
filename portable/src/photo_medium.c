#include "photo_medium.h"

Vec4 particle_group[MAX_VOLUMES / VOLUME_GROUP];
int smoke_count;

static V3 position(Vec4 v) {
    return vec(v.x, v.y, v.z);
}
static V3 camera_vector(V3 v) {
    return vec(dot(v, view.right), dot(v, view.up), dot(v, view.forward));
}
/** Rebuild conservative bounds after the live view sorts particles by depth.
 * The radius encloses the long axis even for camera-aligned streaks. */
void port_particle_groups(void) {
    smoke_count = 0;
    for (int base = 0; base < particle_count; base += VOLUME_GROUP) {
        int end = low(particle_count, base + VOLUME_GROUP);
        V3 center = vec(0, 0, 0);
        for (int i = base; i < end; i++) {
            center = add(center, position(particles[i].volume.center));
            smoke_count += particles[i].volume.energy.w > 0;
        }
        center = scale(center, 1.f / (end - base));
        float radius = 0;
        for (int i = base; i < end; i++) {
            const Volume* v = &particles[i].volume;
            V3 q = sub(position(v->center), center);
            radius = fmaxf(radius, sqrtf(dot(q, q)) + v->center.w / v->axis.w);
        }
        particle_group[base / VOLUME_GROUP] =
            (Vec4){center.x, center.y, center.z, radius * radius * 1.00001f};
    }
}

static bool intersects(V3 c, float r2, V3 origin, V3 d, float start, float stop) {
    V3 offset = sub(c, origin);
    V3 q = sub(offset, scale(d, clampf(dot(offset, d), start, stop)));
    return dot(q, q) <= r2;
}

/** Accumulate extinction and radiance in linear space, before averaging
 * samples. Each reflected or transmitted segment has its own end points. */
float photo_medium(PhotoRay ray, V3* source) {
    V3 origin = camera_vector(sub(ray.start, view.eye));
    V3 d = camera_vector(ray.dir);
    V3 sum = vec(0, 0, 0);
    float total = 0;
    for (int base = 0; base < particle_count; base += VOLUME_GROUP) {
        Vec4 b = particle_group[base / VOLUME_GROUP];
        if (!intersects(position(b), b.w, origin, d, ray.near, ray.far))
            continue;
        int end = low(particle_count, base + VOLUME_GROUP);
        for (int i = base; i < end; i++) {
            const Volume* v = &particles[i].volume;
            if (!source && v->energy.w <= 0)
                continue;
            float r = v->center.w / v->axis.w;
            if (!intersects(position(v->center), r * r, origin, d, ray.near, ray.far))
                continue;
            float tau = fabsf(v->energy.w) * port_optical(v, origin, d, ray.near, ray.far);
            total += tau;
            if (source)
                sum = add(sum, scale(position(v->energy), tau));
        }
    }
    float transmission = expf(-total);
    if (source)
        *source = scale(sum, (1 - transmission) / fmaxf(total, 1e-8f));
    return transmission;
}
