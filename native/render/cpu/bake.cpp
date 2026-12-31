#include "radiance.hpp"
#include "../irradiance_file.h"
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <new>
#include <limits.h>
#include <unistd.h>

using namespace tenon;
using namespace tenon::indirect;

static_assert(sizeof(IrradianceHeader) == 48 && sizeof(IrradianceCell) == 32, "TGI v1 layout");

static uint32_t encode(V c) {
    double peak = std::max({c.x, c.y, c.z});
    if (!(peak > 1e-20 && peak <= 32.0001))
        return 0;
    int e = 0;
    double f = std::frexp(peak, &e) * 256 / peak;
    auto byte = [f](double v) { return uint32_t(std::clamp(v * f + 0.5, 0.0, 255.0)); };
    return uint32_t(e + 128) << 24 | byte(c.z) << 16 | byte(c.y) << 8 | byte(c.x);
}

static uint32_t clearance(const Lighting& light, V p, V direction, double step) {
    Hit hit;
    if (!light.hit(p, direction, 0.0001f, float(2 * step), hit))
        return 255;
    return uint32_t(std::clamp(hit.t * 127.5 / step + .5, 0.0, 255.0));
}

static bool publish(const char* path, const IrradianceHeader& header, const IrradianceCell* cells) {
    char tmp[PATH_MAX];
    int n = std::snprintf(tmp, sizeof tmp, "%s.XXXXXX", path);
    if (n < 1 || size_t(n) >= sizeof tmp)
        return false;
    int fd = mkstemp(tmp);
    if (fd < 0)
        return false;
    FILE* out = fdopen(fd, "wb");
    bool ok = false;
    if (out) {
        size_t count = header.width * header.height * header.depth;
        ok = fwrite(&header, sizeof header, 1, out) == 1 &&
             fwrite(cells, sizeof *cells, count, out) == count && fflush(out) == 0 &&
             fsync(fd) == 0;
        ok = fclose(out) == 0 && ok;
    } else
        close(fd);
    /** A second editor or build may have written the requested name meanwhile. */
    if (ok)
        ok = link(tmp, path) == 0;
    unlink(tmp);
    return ok;
}

extern "C" int32_t tenon_rays_bake(int64_t id, const char* path, int32_t w, int32_t h, int32_t d,
                                   int32_t rays, double ax, double ay, double az, double bx,
                                   double by, double bz) {
    Frame* frame = rt_frame(id);
    IrradianceHeader header = {{'T', 'G', 'I', 0},
                               LIGHT_GRID_VERSION,
                               uint32_t(w),
                               uint32_t(h),
                               uint32_t(d),
                               uint32_t(rays),
                               {float(ax), float(ay), float(az)},
                               {float(bx), float(by), float(bz)}};
    if (!valid_irradiance(&header) || !path || !*path || !frame || frame->gpu ||
        !frame->triangles || !cpu_scene(frame->bvh))
        return 0;
    auto cells = std::unique_ptr<IrradianceCell[]>(new (std::nothrow) IrradianceCell[w * h * d]);
    if (!cells)
        return 0;
    const V start{header.low[0], header.low[1], header.low[2]};
    const V step{(header.high[0] - start.x) / (w - 1), (header.high[1] - start.y) / (h - 1),
                 (header.high[2] - start.z) / (d - 1)};
    const Lighting light(*frame);
    const Directions cast(rays);
    bool ok = rows(h * d, [&](unsigned row) {
        for (int x = 0; x < w; ++x) {
            V p = start + step * V{double(x), double(row % h), double(row / h)};
            IrradianceCell& dest = cells[row * w + x];
            Cell cell;
            cast.fill(light, p, cell);
            for (int i = 0; i < 6; ++i)
                dest.rgb[i] = encode(cell.lobes[i]);
            for (int k = 0; k < 2; k++) {
                double sign = k == 0 ? 1 : -1;
                dest.reach[k] = clearance(light, p, {sign, 0, 0}, step.x) |
                                clearance(light, p, {0, sign, 0}, step.y) << 8 |
                                clearance(light, p, {0, 0, sign}, step.z) << 16;
            }
        }
    });
    return ok && publish(path, header, cells.get());
}
