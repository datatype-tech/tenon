#include "particles.h"
#include "effects.h"

PortParticle particles[MAX_VOLUMES];
int particle_count;
static int submitted;

static Vec4 camera(V3 v, float w) {
    return (Vec4){dot(v, view.right), dot(v, view.up), dot(v, view.forward), w};
}
static float extent(float axis, float stretch) {
    return sqrtf(1 + axis * axis * stretch);
}
/** Project a box enclosing the stretched sphere. This also covers ellipsoids
 * intersecting the near plane, without projecting points behind the camera. */
static float lower(float p, float near_z, float far_z, float scale) {
    return clampf(p * scale / (p < 0 ? near_z : far_z), -1, 1);
}
static bool project(PortParticle* particle) {
    Volume volume = particle->volume;
    Vec4 p = volume.center, a = volume.axis;
    float stretch = 1 / (a.w * a.w) - 1;
    float dz = p.w * extent(a.z, stretch);
    if (p.z + dz <= port_near || p.z - dz >= 10000)
        return false;
    float near_z = view.ortho ? 1 : fmaxf(port_near, p.z - dz);
    float far_z = view.ortho ? 1 : p.z + dz;
    float dx = p.w * extent(a.x, stretch), dy = p.w * extent(a.y, stretch);
    float sx = 2 * view.focal / screen.width, sy = 2 * view.focal / screen.height;
    Vec4 b = {lower(p.x - dx, near_z, far_z, sx), lower(p.y - dy, near_z, far_z, sy),
              -lower(-p.x - dx, near_z, far_z, sx), -lower(-p.y - dy, near_z, far_z, sy)};
    particle->bounds = b;
    return b.x < b.z && b.y < b.w;
}

int32_t tenon_effects_begin(int64_t frame) {
    if (frame != 1)
        return 0;
    submitted = particle_count = view.lights = 0;
    return 1;
}
int32_t tenon_effects_put(int64_t frame, double x, double y, double z, double radius, double ax,
                          double ay, double az, double ratio, double r, double g, double b,
                          double density) {
    if (frame != 1 || submitted >= MAX_VOLUMES ||
        !(fabs(x) <= 1e8 && fabs(y) <= 1e8 && fabs(z) <= 1e8 && radius > 0 && radius <= 1e4 &&
          ratio >= 0.01 && ratio <= 1 && fabs(ax) <= 1 && fabs(ay) <= 1 && fabs(az) <= 1 &&
          fabs(r) <= 1e6 && fabs(g) <= 1e6 && fabs(b) <= 1e6 && fabs(density) <= 1e4))
        return 0;
    PortParticle* dest = particles + particle_count;
    dest->order = submitted++;
    dest->volume = (Volume){camera(sub(vec(x, y, z), view.eye), radius),
                            camera(unit(vec(ax, ay, az)), ratio),
                            {r, g, b, density}};
    /** A particle outside the live frustum can appear in glass, cast a shadow
     * or reach an off-axis lens sample in a photograph. */
    if (density != 0) {
        if (!project(dest))
            dest->bounds = (Vec4){2, 2, -2, -2};
        particle_count++;
    }
    return 1;
}
int32_t tenon_effects_bound(int64_t frame, int32_t group, double x, double y, double z,
                            double squared_radius) {
    return frame == 1 && (unsigned)group < MAX_VOLUMES / VOLUME_GROUP && fabs(x) <= 1e8 &&
           fabs(y) <= 1e8 && fabs(z) <= 1e8 && squared_radius >= 0 && squared_radius <= 1e18;
}
static int order(const void* a, const void* b) {
    const PortParticle *p = a, *q = b;
    float diff = q->volume.center.z - p->volume.center.z;
    return diff < 0 ? -1 : diff > 0 ? 1 : p->order - q->order;
}
void port_particles_prepare(void) {
    if (particle_count > 1)
        qsort(particles, particle_count, sizeof(PortParticle), order);
    port_particle_groups();
}

static float integral(float t, float c) {
    return t * (c * c + t * t * (0.2f * t * t - (2.f / 3) * c));
}
static V3 xyz(Vec4 v) {
    return vec(v.x, v.y, v.z);
}
static V3 compress(V3 v, V3 axis, float ratio) {
    return add(v, scale(axis, (ratio - 1) * dot(v, axis)));
}
/** Same compact quartic kernel as engine.render.cpu.medium. Integrate up
 * to the nearest opaque surface, including when the camera is inside. */
float port_optical(const Volume* v, V3 origin, V3 ray, float near_t, float far_t) {
    V3 axis = xyz(v->axis);
    V3 delta = compress(sub(origin, xyz(v->center)), axis, v->axis.w);
    V3 d = compress(ray, axis, v->axis.w);
    float inv = 1 / dot(d, d);
    float at = -dot(delta, d) * inv;
    V3 closest = add(delta, scale(d, at));
    float r = v->center.w, c = 1 - dot(closest, closest) / (r * r);
    if (c <= 0)
        return 0;
    float factor = sqrtf(inv), span = sqrtf(c), k = 1 / (factor * r);
    float lo = fmaxf(-span, (near_t - at) * k);
    float hi = fminf(span, (far_t - at) * k);
    if (lo >= hi)
        return 0;
    return fmaxf(0, integral(hi, c) - integral(lo, c)) * 0.9375f * factor;
}

static float tone(float v) {
    return v > 0 ? 255 * sqrtf(v / (0.81f + v)) : 0;
}
void port_particles_draw(void) {
    const int w = screen.width, h = screen.height;
    for (int i = 0; i < particle_count; i++) {
        const Volume* v = &particles[i].volume;
        Vec4 b = particles[i].bounds, e = v->energy;
        if (b.x > b.z)
            continue;
        V3 source = vec(tone(e.x), tone(e.y), tone(e.z));
        int left = (int)((1 + b.x) * 0.5f * w), right = (int)ceilf((1 + b.z) * 0.5f * w);
        int top = (int)((1 - b.w) * 0.5f * h), bottom = (int)ceilf((1 - b.y) * 0.5f * h);
        for (int y = top; y < bottom; y++)
            for (int x = left; x < right; x++) {
                int index = y * w + x;
                float d = screen.depth[index];
                float z = d > 0 ? fminf(10000, 1 / d - (view.ortho ? 1 : 0)) : 10000;
                V3 xy =
                    vec((x + 0.5f - 0.5f * w) / view.focal, (0.5f * h - y - 0.5f) / view.focal, 0);
                V3 origin = view.ortho ? xy : vec(0, 0, 0);
                V3 ray = view.ortho ? vec(0, 0, 1) : unit(vec(xy.x, xy.y, 1));
                float depth = port_optical(v, origin, ray, port_near / ray.z, z / ray.z);
                if (depth <= 0)
                    continue;
                float alpha = 1 - expf(-fabsf(e.w) * depth);
                screen.pixels[index] = color(mix(rgb(screen.pixels[index]), source, alpha));
            }
    }
}
