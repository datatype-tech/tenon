#ifndef TENON_PANORAMA_H
#define TENON_PANORAMA_H
#include "draw.h"
#include "render/dome.h"

static inline V3 panorama_sky(V3 d, float rough) {
    Vec4 r = dome_radiance(&view.dome, view.texels, (Vec4){d.x, d.y, d.z, 0}, rough);
    return vec(255 * sqrtf(r.x / (r.x + 0.81f)), 255 * sqrtf(r.y / (r.y + 0.81f)),
               255 * sqrtf(r.z / (r.z + 0.81f)));
}

static inline V3 panorama_light(const Paint* mat, V3 n, V3 eye, V3 f0) {
    float nv = sat(dot(eye, n));
    V3 white = vec(1, 1, 1), f = mix(f0, white, powf(1 - nv, 5));
    V3 dir = sub(scale(n, 2 * nv), eye);
    Vec4 sky = dome_radiance(&view.dome, view.texels, (Vec4){dir.x, dir.y, dir.z, 0}, mat->rough);
    Vec4 sh = dome_diffuse(&view.dome, (Vec4){n.x, n.y, n.z, 0});
    V3 kd = scale(multiply(mat->base, sub(white, f)), 1 - mat->metal);
    V3 diffuse = multiply(kd, vec(sh.x, sh.y, sh.z));
    V3 specular = multiply(f, vec(sky.x, sky.y, sky.z));
    return add(diffuse, scale(specular, 1 - 0.48f * mat->rough));
}
#endif
