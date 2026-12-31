#include "radiance.hpp"
#include <cstring>

using namespace tenon;
using namespace tenon::indirect;

/** Return a smooth confidence near the edge of the finer grid. At a wall,
 * use exact segment visibility to reject energy from the adjacent room. */
double Cascade::sample(const Lighting& lights, V p, V n, V& color) const {
    V local = p * (1 / spacing) - V{start.x + 0.5, start.y + 0.5, start.z + 0.5};
    double edge = std::min({local.x, local.y, local.z, width - 1 - local.x, height - 1 - local.y,
                            width - 1 - local.z});
    if (!(edge > 0))
        return 0;
    int x = int(local.x), y = int(local.y), z = int(local.z);
    double u = local.x - x, v = local.y - y, w = local.z - z;
    V origin = p + n * 0.00045;
    V sum{};
    double total_weight = 0;
    for (int i = 0; i < 8; i++) {
        double weight = (i & 1 ? u : 1 - u) * (i & 2 ? v : 1 - v) * (i & 4 ? w : 1 - w);
        if (weight < 0.00001)
            continue;
        Index key{start.x + x + (i & 1), start.y + y + ((i >> 1) & 1), start.z + z + (i >> 2)};
        V delta = position(key) - origin;
        double cosine = dot(n, delta);
        if (cosine <= 0)
            continue;
        double distance = std::sqrt(dot(delta, delta));
        V direction = delta * (1 / distance);
        if (distance > 0.0015 && lights.blocked(origin, direction, float(distance - 0.00025)))
            continue;
        const Cell& cell = cells[slot(key)];
        weight *= 0.22 + 0.78 * cosine / distance;
        total_weight += weight;
        sum = sum + cell.evaluate(n) * weight;
    }
    if (total_weight <= 0.001)
        return 0;
    color = sum * (1 / total_weight);
    double fade = std::min(1.0, edge);
    return fade * fade * (3 - 2 * fade);
}

bool Radiance::sample(const Lighting& light, V p, V n, V& result) const {
    double alpha = grids[0].sample(light, p, n, result);
    if (alpha >= 1)
        return true;
    V coarse{};
    if (grids[1].sample(light, p, n, coarse) > 0) {
        result = alpha > 0 ? mix(coarse, result, alpha) : coarse;
        return true;
    }
    return alpha > 0;
}

bool Radiance::refresh(const Frame& f, const Lighting& lights, int directions, int budget) {
    const Scene& s = f.scene;
    const Camera& camera = s.current;
    Vec4 environment[] = {s.zenith, s.horizon, s.ground};
    V up = xyz(camera.up);
    double footprint = std::sqrt(dot(up, up)) / s.height * (camera.origin.w ? -1 : 1);
    /** Only ordinary geometry motion can use a delayed refresh. A cut,
     * structural change, changed illumination or a different material table
     * must be visible on the first frame, even when the allowance is small. */
    bool moving = f.dirty || revision != f.revision;
    bool reset = anisotropy != f.anisotropy || revision < 0 || !s.history || (moving && !budget) ||
                 materials != f.material_count || triangles != f.triangles ||
                 shading != f.shading || samples != directions ||
                 (moving && (std::memcmp(paints, s.materials, sizeof(Material) * materials) ||
                             std::memcmp(maps, s.mapping, sizeof(maps[0]) * materials))) ||
                 far_clip != camera.lens.w || count != s.light_count ||
                 std::memcmp(lamps, s.lights, sizeof(Light) * s.light_count) ||
                 std::memcmp(sky, environment, sizeof(sky)) ||
                 std::memcmp(&dome, &s.dome, sizeof(dome)) ||
                 (f.texel_count && std::abs(footprint - pixel) > std::abs(pixel) * 1e-6);
    /** Quantize scale separately from the world-space origin. Recenter on
     * whole cells only. A one-cell translation retains all but one slab. */
    double focus = camera.lens.y;
    V target = xyz(camera.origin) + xyz(camera.forward) * focus;
    double pitch = std::exp2(std::clamp(std::round(std::log2(focus / 5)), -3.0, 7.0));
    struct Task {
        Cell* cell;
        V position;
    };
    std::array<Task, 2 * Cascade::total> jobs;
    updated = pending = 0;
    if (reset)
        cursor = 0;
    for (Cascade& grid : grids) {
        bool clear = reset || grid.spacing != pitch;
        grid.spacing = pitch;
        Index start{int(std::floor(target.x / pitch)) - grid.width / 2,
                    int(std::floor(target.y / pitch)) - grid.height / 2,
                    int(std::floor(target.z / pitch)) - grid.width / 2};
        grid.start = start;
        for (int k = 0; k < grid.total; k++) {
            Index p{start.x + k % grid.width, start.y + (k / grid.width) % grid.height,
                    start.z + k / (grid.width * grid.height)};
            Cell& cell = grid.cells[grid.slot(p)];
            if (!clear && cell.ready && cell.key == p) {
                cell.pending |= moving;
                pending += cell.pending;
                continue;
            }
            cell.pending = false;
            cell.key = p;
            cell.ready = false;
            jobs[updated++] = {&cell, grid.position(p)};
        }
        pitch *= 4;
    }
    required = updated;
    /** A coprime step interleaves levels and spatial locations. No cell can
     * starve under continuous motion, and the queue drains after motion stops. */
    constexpr int total = 2 * Cascade::total;
    const int allowance = budget ? budget : total;
    for (int k = 0; k < total && pending && updated - required < allowance; ++k) {
        auto& grid = grids[cursor / Cascade::total];
        auto& cell = grid.cells[cursor % Cascade::total];
        cursor = (cursor + 431) % total;
        if (!cell.pending)
            continue;
        cell.pending = false;
        --pending;
        jobs[updated++] = {&cell, grid.position(cell.key)};
    }
    if (updated) {
        Directions rays(directions);
        if (!rows(updated,
                  [&](unsigned i) { rays.fill(lights, jobs[i].position, *jobs[i].cell); })) {
            revision = -1;
            return false;
        }
    }
    if (moving || reset) {
        triangles = f.triangles;
        materials = f.material_count;
        std::memcpy(paints, s.materials, sizeof(Material) * materials);
        std::memcpy(maps, s.mapping, sizeof(maps[0]) * materials);
    }
    revision = f.revision;
    anisotropy = f.anisotropy;
    shading = f.shading;
    count = s.light_count;
    samples = directions;
    far_clip = camera.lens.w;
    pixel = footprint;
    std::memcpy(sky, environment, sizeof(sky));
    dome = s.dome;
    std::memcpy(lamps, s.lights, sizeof(Light) * count);
    return true;
}

extern "C" void radiance_destroy(Radiance* volume) {
    delete volume;
}

extern "C" int32_t tenon_rays_grid(int64_t id, int32_t field) {
    const Frame* f = rt_frame(id);
    if (!f || (unsigned)field > 5)
        return -1;
    if (!f->radiance)
        return 0;
    int total = 2 * Cascade::total, fresh = f->radiance->updated;
    int stats[] = {total,
                   total - fresh,
                   fresh,
                   fresh * f->radiance->samples,
                   f->radiance->pending,
                   f->radiance->required};
    return stats[field];
}
