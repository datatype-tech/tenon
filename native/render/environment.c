#include "../environment.h"
#include "../grade.h"
#include "scene.h"
#include <math.h>

#ifdef TENON_NATIVE_PREVIEW
int run_weather(Frame* frame);
int run_grade(Frame* frame, const TenonGrade* grade);
int run_water(Frame* frame);
#endif

int32_t tenon_environment_begin(int64_t frame, int32_t active, double time, double speed,
                                double rain, double cloud, double flash, double density,
                                double fog_start) {
    Frame* f = rt_frame(frame);
    if (!f || f->completed || !f->pixel_count || (unsigned)active > 1 ||
        !(time >= 0 && time <= 1.1e8 && speed >= 0 && speed <= 85 && rain >= 0 && rain <= 1 &&
          cloud >= 0 && cloud <= 1 && flash >= 0 && flash < 1e4 && density >= 0 && density <= 1e6 &&
          fog_start >= 0 && fog_start <= 1e8))
        return 0;
#ifdef TENON_NATIVE_PREVIEW
    Climate* c = &f->climate;
    c->colors = c->count = c->wakes = 0;
    c->active = active;
    c->stars = 0;
    c->fill = 1;
    c->time = time;
    c->speed = speed;
    c->rain = rain;
    c->cover = cloud;
    c->flash = flash;
    c->density = density;
    c->fog_start = fog_start;
    return 1;
#else
    return 2;
#endif
}

int32_t tenon_environment_cycle(int64_t frame, double stars, double fill, double r, double g,
                                double b) {
    Frame* f = rt_frame(frame);
    if (!f || f->completed || !f->pixel_count || !f->climate.active ||
        !(stars >= 0 && stars <= 1 && fill >= 0 && fill <= 1 && r >= 0 && r <= 5 && g >= 0 &&
          g <= 5 && b >= 0 && b <= 5))
        return 0;
    f->climate.stars = stars;
    f->climate.fill = fill;
    return 1;
}

int32_t tenon_environment_scatter(int64_t frame, int32_t slot, double gain) {
    Frame* f = rt_frame(frame);
    if (!f || (unsigned)slot >= f->scene.light_count || !(gain >= 0 && gain <= 64))
        return 0;
    Light* lamp = &f->scene.lights[slot];
    if (lamp->position.w != 1 &&
        !(lamp->position.w == 2 && lamp->cone.y > 0 && lamp->cone.x > lamp->cone.y))
        return 0;
    lamp->cone.z = (float)gain;
    return 1;
}

int32_t tenon_environment_color(int64_t frame, int32_t slot, double r, double g, double b) {
    Frame* f = rt_frame(frame);
    if (!f || f->completed || !f->pixel_count || (unsigned)slot >= 6 ||
        !(fabs(r) <= 1e6 && fabs(g) <= 1e6 && fabs(b) <= 1e6))
        return 0;
    double* color = f->climate.color[slot];
    color[0] = r;
    color[1] = g;
    color[2] = b;
    f->climate.colors |= 1u << slot;
    return 1;
}

int32_t tenon_environment_water(int64_t frame, int32_t object, int32_t kind, double level,
                                double flow, double foam, double impact, double r, double g,
                                double b, double ar, double ag, double ab) {
    Frame* f = rt_frame(frame);
    if (!f || f->completed || f->climate.count >= MAX_WATER || f->climate.colors != 63 ||
        object <= 0 || object > 16777215 || kind < 1 || kind > 3 ||
        !(fabs(level) <= 1e6 && fabs(impact) <= 1e6 && fabs(flow) <= 100 && foam >= 0 &&
          foam <= 1 && r >= 0 && r <= 10 && g >= 0 && g <= 10 && b >= 0 && b <= 10 && ar >= 0 &&
          ar <= 100 && ag >= 0 && ag <= 100 && ab >= 0 && ab <= 100))
        return 0;
    f->climate.water[f->climate.count++] =
        (Fluid){object, kind, level, flow, foam, impact, {r, g, b}, {ar, ag, ab}};
    return 1;
}

int32_t tenon_environment_wake(int64_t frame, int32_t object, double x, double z, double dx,
                               double dz, double scale, double power) {
    Frame* f = rt_frame(frame);
    if (!f || f->completed || f->climate.wakes >= MAX_WAKES || f->climate.colors != 63 ||
        object <= 0 || object > 16777215 ||
        !(fabs(x) <= 1e6 && fabs(z) <= 1e6 && fabs(dx * dx + dz * dz - 1.0) < 1e-6 &&
          scale >= 1e-4 && scale <= 20 && power >= 0 && power <= 1))
        return 0;
    f->climate.wake[f->climate.wakes++] = (Wake){object, x, z, dx, dz, scale, power};
    return 1;
}

int32_t tenon_environment_apply(int64_t frame, int32_t pass) {
    Frame* f = rt_frame(frame);
    if (!f || !f->pixels || f->completed || !f->pixel_count || f->climate.colors != 63 ||
        (unsigned)pass > 1)
        return 0;
#ifdef TENON_NATIVE_PREVIEW
    f->hdr_changed = true;
    return pass ? run_weather(f) : run_water(f);
#else
    return 0;
#endif
}

int32_t tenon_environment_grade(int64_t frame, double ev, double contrast, double saturation,
                                double temperature, double vignette, double bloom) {
    Frame* f = rt_frame(frame);
    TenonGrade grade;
    if (!f || !f->pixels || f->completed || !f->pixel_count ||
        !tenon_grade_init(&grade, ev, contrast, saturation, temperature, vignette, bloom))
        return 0;
#ifdef TENON_NATIVE_PREVIEW
    f->hdr_changed = true;
    return run_grade(f, &grade);
#else
    return 2;
#endif
}

int32_t tenon_environment_night(int64_t id, double top_r, double top_g, double top_b, double mist_r,
                                double mist_g, double mist_b, double floor_r, double floor_g,
                                double floor_b, double moon_r, double moon_g, double moon_b,
                                double cx, double cy, double start, double extinction,
                                double radius, double wind, double offset, double bloom) {
    Frame* f = rt_frame(id);
    double params[] = {top_r,   top_g,      top_b,  mist_r, mist_g, mist_b, floor_r,
                       floor_g, floor_b,    moon_r, moon_g, moon_b, cx,     cy,
                       start,   extinction, radius, wind,   offset, bloom};
    if (!f || !f->pixels || f->completed || !f->pixel_count || radius < 0 || extinction < 0)
        return 0;
    for (unsigned i = 0; i < 20; ++i)
        if (!(fabs(params[i]) <= 1e12))
            return 0;
#ifdef TENON_NATIVE_PREVIEW
    extern int run_night(Frame*, const double*);
    f->hdr_changed = true;
    return run_night(f, params);
#else
    return 2;
#endif
}
