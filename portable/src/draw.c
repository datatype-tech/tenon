#include "monitor.h"
#include "draw.h"
#include "environment.h"
#include "render.h"
#include "mesh.h"
#include "particles.h"
#include "reconstruct.h"

PortView view;
Surface screen;
const float port_near = 0.04f;

bool port_surface(int width, int height) {
    if (screen.pixels)
        return false;
    return port_resize(width, height);
}

// Keep the previous surface on allocation failure. Only the output and
// sampling history change. Geometry, assets, fonts and controls stay live.
bool port_resize(int width, int height) {
    if (width < 160 || height < 90 || width > 3840 || height > 2160)
        return false;
    if (width == screen.width && height == screen.height)
        return true;
    size_t count = (size_t)width * height;
    uint32_t* pixels = calloc(count, sizeof(uint32_t));
    float* depth = malloc(count * sizeof(float));
    if (!pixels || !depth) {
        free(pixels);
        free(depth);
        return false;
    }
    free(screen.pixels);
    free(screen.depth);
    screen = (Surface){width, height, pixels, depth, screen.hardware, false};
    tenon_rt_reset_history(1);
    return true;
}
void port_release(void) {
    port_free_geometry();
    port_lens_release();
    port_free_fonts();
    free(screen.pixels);
    free(screen.depth);
    screen = (Surface){0};
}
int32_t tenon_port_camera(double ex, double ey, double ez, double tx, double ty, double tz,
                          double ux, double uy, double uz, double fov, double ortho) {
    if (!screen.pixels || !(fov > 0 && fov < 179 && ortho >= 0))
        return 0;
    view = (PortView){0};
    view.eye = vec(ex, ey, ez);
    view.target = vec(tx, ty, tz);
    view.forward = unit(sub(view.target, view.eye));
    view.right = unit(cross(view.forward, vec(ux, uy, uz)));
    view.up = cross(view.right, view.forward);
    V3 d = sub(view.target, view.eye);
    view.focus = sqrtf(dot(d, d));
    view.ortho = ortho > 0;
    // Round only the finished focal length. A one-ULP difference in tanf
    // across C runtimes shifts primary rays and is amplified by reprojection.
    double half_extent = view.ortho ? ortho * 0.5 : tan(fov * (3.14159265358979323846 / 360.0));
    view.focal = (float)(0.5 * screen.height / half_extent);
    port_begin_geometry();
    return dot(view.up, view.up) > 0.99f;
}

int32_t tenon_port_lens(double aperture, double focus) {
    if (!(aperture >= 0 && aperture <= 1e8 && focus >= 0 && focus <= 1e10))
        return 0;
    if (focus > 0)
        view.focus = fmaxf(focus, 1e-5f);
    view.aperture = view.ortho ? 0 : aperture;
    return view.focus > 0 && isfinite(view.focus);
}
int32_t tenon_port_sky(int32_t mode, double time, double wind, int32_t top, int32_t horizon,
                       int32_t ground) {
    if ((unsigned)mode > 8)
        return 0;
    view.mode = mode;
    view.time = time;
    view.wind = wind;
    view.top = rgb(top);
    view.horizon = rgb(horizon);
    view.ground = rgb(ground);
    return 1;
}

int32_t tenon_port_material(int32_t index, double r, double g, double b, double metal, double rough,
                            double er, double eg, double eb, double mapping_scale) {
    if (index != view.materials || (unsigned)index >= MAX_MATERIALS)
        return 0;
    view.paint[view.materials++] = (Paint){.base = vec(r, g, b), .emission = vec(er, eg, eb),
        .metal = metal, .rough = rough, .scale = mapping_scale, .ior = 1.5f, .f0 = .04f};
    return 1;
}

int32_t tenon_texture_attach(int64_t id, int64_t frame) {
    const Atlas* a = get_atlas(id);
    if (!a || frame != 1 || a->pending)
        return 0;
    view.texels = atlas_pixels(a);
    view.texel_revision = a->revision;
    view.dome = a->dome;
    if (tenon_port_option(EFFECTS) == 2)
        view.baked = a->baked;
    view.texel_count = (int)atlas_size(a);
    view.atlas = (int)id;
    for (int i = 0; i < view.materials; ++i) {
        const Texture* map = &a->maps[i][0];
        view.paint[i].mapping = a->mapping[i];
        view.blended |= (map->flags & MAP_BLEND) != 0;
        for (int k = 0; k < MAP_COUNT; k++)
            if (map[k].width || (map[k].flags & MAP_ALPHA))
                view.paint[i].texture = map;
    }
    return 1;
}

int32_t tenon_rt_light(int64_t id, int32_t kind, double px, double py, double pz, double dx,
                       double dy, double dz, double r, double g, double b, double range,
                       double spread, double inner, double outer) {
    if (id != 1 || view.lights >= MAX_LIGHTS || (unsigned)kind > 3)
        return 0;
    view.light[view.lights++] = (Lamp){vec(px, py, pz),
                                       unit(vec(dx, dy, dz)),
                                       vec(r, g, b),
                                       range * range,
                                       spread,
                                       inner,
                                       outer,
                                       0,
                                       kind};
    return 1;
}
int32_t tenon_environment_water(int64_t frame, int32_t object, int32_t kind, double level,
                                double flow, double foam, double impact, double r, double g,
                                double b, double ar, double ag, double ab) {
    if (frame != 1 || view.waters >= 128 || kind < 1 || kind > 3 || object < 1)
        return 0;
    view.water[view.waters++] =
        (Liquid){object, kind, level, flow, foam, impact, vec(r, g, b), vec(ar, ag, ab)};
    return 1;
}
int32_t tenon_environment_wake(int64_t frame, int32_t object, double x, double z, double dx,
                               double dz, double scale, double power) {
    if (frame != 1 || view.trails >= 8)
        return 0;
    view.wake[view.trails++] = (Trail){object, x, z, dx, dz, scale, power};
    return 1;
}
int32_t tenon_port_finish(void) {
    port_particles_prepare();
    if (!port_draw_geometry())
        return 0;
#ifndef __wasm__
    port_mark(TRACE_END);
#endif
    port_precipitation();
    return 1;
}

int32_t tenon_environment_begin(int64_t frame, int32_t active, double time, double speed,
                                double rain, double cloud, double flash, double density,
                                double start) {
    if (frame != 1)
        return 0;
    view.fog = active ? density : view.mode == 8 ? 0.034f : 0.0f;
    view.fog_start = start;
    view.flash = flash;
    view.stars = -1;
    view.daylight = 1;
    view.solar = vec(0, 0, 0);
    view.overcast = active ? sat((cloud - 0.55f) * 2.2f) : 0;
    if (view.mode == 8)
        view.horizon = vec(41, 93, 112);
    view.sun = view.lights && !view.light[0].kind ? scale(view.light[0].d, -1)
                                                  : unit(vec(0.3f, 0.4f, -0.86f));
    return 1;
}

int32_t tenon_environment_cycle(int64_t frame, double stars, double fill, double r, double g,
                                double b) {
    if (frame != 1 || !(stars >= 0 && stars <= 1 && fill >= 0 && fill <= 1 && r >= 0 && r <= 5 &&
                        g >= 0 && g <= 5 && b >= 0 && b <= 5))
        return 0;
    view.stars = stars;
    view.solar = scale(vec(sqrtf(r), sqrtf(g), sqrtf(b)), 255);
    view.daylight = sqrtf(fill);
    return 1;
}

int32_t tenon_mesh_vertex(int64_t frame, int32_t i, double x, double y, double z, double nx,
                          double ny, double nz, double u, double v, double px, double py, double pz,
                          int32_t animated) {
    return tenon_mesh_vertex_uvs(frame, i, x, y, z, nx, ny, nz, u, v, 0, 0, px, py, pz, animated);
}
