#include "light.hpp"
#include "ripple.hpp"

extern "C" int cpu_prepare_scene(Frame* f);

using namespace tenon;
using namespace tenon::outdoors;

namespace {
struct Film {
    const Scene& scene;
    const Lighting lighting;
    const Sky sky;
    const Camera& c;

    explicit Film(const Frame& f) : scene(f.scene), lighting(f), sky(f.climate), c(scene.current) {}

    V illuminate(Hit& h, V d) const {
        const auto surf = lighting.surface(h,d,false);
        V sun = sky.light * (1.14 * std::max(0.0, dot(h.n, sky.sun)));
        V rgb = surf.emission + surf.base * (sun + sky.mist * (0.38*surf.occlusion));
        if (sky.w.active && h.t > 5)
            rgb = mix(rgb, sky.fog(d), 1.0 - std::exp(-sky.w.density * (h.t - 5)));
        return rgb;
    }

    V environment(V p, V n, V d, int object) const {
        V r = d - n * (2 * dot(d, n));
        Hit h;
        bool hit = lighting.hit(p + n * 0.0015, r, 0.006f, c.lens.w, h);
        if (hit && int(h.id) != object) return illuminate(h, r);
        if (!sky.w.active) {
            V rgb = mix(xyz(scene.horizon), r.y > 0 ? xyz(scene.zenith) : xyz(scene.ground),
                        std::pow(std::abs(r.y), 0.55));
            if (scene.light_count && scene.lights[0].position.w == 0) {
                double a = std::max(0.0, -dot(r, xyz(scene.lights[0].direction)));
                rgb = rgb + xyz(scene.lights[0].energy) * (0.075 * std::pow(a,24) + 1.5 * std::pow(a,800));
            }
            return rgb;
        }
        double k = std::max(0.0, dot(r, sky.sun));
        double visibility = hit ? 1.0 - smooth(0.08, 0.71, h.t) : 1.0;
        double sun = k > 0.752 ? 2.2 * std::pow(k, 123.0) : 0.0;
        if (k > 0.951) sun += 15.0 * std::pow(k, 1040.0);
        double glare = visibility * sun * (1.0 - 0.94 * sky.w.rain);
        return sky.sky(r, false) * (0.71 + 0.29 * visibility) + sky.light * glare;
    }

    V shade(const Fluid& mat, V p, V n, V d, double depth) const {
        if (mat.kind == 3) return waterfall(mat, p, n, sky);
        if (dot(n,d) > 0) n = n * (-1);
        V waves = sky.w.wakes && depth < 85 ? wake(mat.object, p, sky.w) : V{};
        V fine = unit(n + (ripple(p, mat, sky.w, depth) + V{waves.x, 0, waves.z}));
        if (dot(fine,d) < -0.001) n = fine;
        double nv = std::clamp(-dot(d,n),0.0,1.0);
        V reflected = environment(p, n, d, mat.object);
        constexpr double ior = 1.333, eta = 1 / ior;
        double cosine = std::sqrt(1.0 - eta * eta * (1 - nv * nv));
        V dir = d * eta - n * (cosine - eta * nv);
        Hit h;
        bool hit = lighting.hit(p - n * 0.0015, dir, 0.004f, c.lens.w, h);
        double distance = hit && int(h.id) != mat.object ? h.t : 1000;
        V color = vector(mat.tint) * sky.w.fill * (0.76 + 0.45 * std::max(0.0, dot(n, sky.sun)));
        if (hit) {
            V k = vector(mat.attenuation) * (-distance);
            V tr{std::exp(k.x),std::exp(k.y),std::exp(k.z)};
            if (std::max({tr.x,tr.y,tr.z}) > 0.002) {
                double a = std::sin(h.p.x*5.2+h.p.z*3.1+sky.w.time*2.9)+std::sin(h.p.z*7.1-sky.w.time*3.5);
                double caustic = 0.74 + 0.64 * std::exp(-14.0*a*a);
                V bed = illuminate(h,dir) * caustic;
                color = color * (V{1,1,1} - tr) + bed * tr;
            }
        }
        double rs = (nv - ior * cosine) / (nv + ior * cosine);
        double rp = (ior * nv - cosine) / (ior * nv + cosine);
        color = mix(color,reflected,0.5*(rs*rs+rp*rp));
        double bubbles = foam(mat,p,distance,sky.w,depth,waves.y);
        return mix(color,V{0.57,0.72,0.75}*sky.w.fill+sky.light*0.34,bubbles);
    }

    void draw(Pixel* row, unsigned y) const {
        double jx = scene.jitter.z < 0 ? scene.jitter.x : 0;
        double jy = scene.jitter.z < 0 ? scene.jitter.y : 0;
        V dy = xyz(c.up) * (1.0-(2*y+1+2*jy)/scene.height);
        int last = -1;
        const Fluid* mat = nullptr;
        for (unsigned x = 0; x < scene.width; ++x) {
            Pixel& v = row[x];
            int object = int(v.motion_id.z);
            if (object <= 0) continue;
            if (object != last) {
                last = object;
                mat = nullptr;
                for (unsigned j = 0; j < sky.w.count; ++j)
                    if (sky.w.water[j].object == object) { mat = &sky.w.water[j]; break; }
            }
            if (!mat) continue;
            double depth = v.color_depth.w;
            V delta = xyz(c.right)*((2*x+1+2*jx)/scene.width-1)+dy;
            V p = xyz(c.origin)+(xyz(c.forward)*depth+delta*(c.origin.w ? 1.0 : depth));
            V dir = c.origin.w ? xyz(c.forward) : unit(xyz(c.forward)+delta);
            v.color_depth = shade(*mat,p,unit(xyz(v.normal_roughness)),dir,depth).vec(float(depth));
        }
    }
};
} /** namespace */

extern "C" int run_water(Frame* f) {
    if (!f->climate.count || !cpu_prepare_scene(f)) return 0;
    Film film(*f);
    return rows(f->scene.height, [&](unsigned y) { film.draw(f->pixels + y*f->scene.width, y); });
}
