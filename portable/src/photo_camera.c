#include "photo_light.h"
#include "photo_medium.h"
#include "filmic.h"

static PhotoRay primary(const Photo* image, int x, int y, Sequence s) {
    float u = image->samples == 1 ? .5f : uniform(s, 0);
    float v = image->samples == 1 ? .5f : uniform(s, 1);
    float dx = (x + u - screen.width * .5f) / view.focal;
    float dy = (screen.height * .5f - y - v) / view.focal;
    V3 delta = add(scale(view.right, dx), scale(view.up, dy));
    V3 origin = view.eye, dir = view.forward;
    if (view.ortho)
        origin = add(origin, delta);
    else {
        dir = add(dir, delta);
        if (image->aperture > 0) {
            V3 p = disk(s, 2);
            V3 offset = scale(add(scale(view.right, p.x), scale(view.up, p.y)), image->aperture);
            origin = add(origin, offset);
            dir = sub(dir, scale(offset, 1 / image->focus));
        }
        dir = unit(dir);
    }
    return (PhotoRay){origin, dir, port_near / fmaxf(1e-6f, dot(dir, view.forward)), 1e9f,
                      uniform(s, 6)};
}
PhotoPixel photo_sample(const Photo* image, int x, int y) {
    Sequence s = {photo_hash((uint32_t)(y * screen.width + x) + 18381u), 0};
    V3 sum = black();
    PhotoPixel first = {0};
    for (; s.index < image->samples; s.index++) {
        PhotoRay ray = primary(image, x, y, s);
        PhotoPixel guide = {0};
        PhotoHit hit;
        bool found = photo_cast(&image->mesh, ray, &hit);
        V3 color = found ? photo_shade(image, ray, hit, s, &guide) : photo_sky(ray.dir);
        if (found)
            ray.far = hit.t;
        sum = add(sum, photo_volume(ray, color));
        if (!s.index)
            first = guide;
    }
    first.beauty = scale(sum, 1.0f / image->samples);
    return first;
}

static float srgb(double c) {
    double value = c < .0031308 ? 12.92 * c : 1.055 * pow(c, 1.0 / 2.4) - .055;
    return (float)(255 * value + .5);
}

/** Keep depth discontinuities, material transitions and reflected detail.
 * Only read unfiltered HDR samples, so thread count cannot change the image. */
static V3 denoise(const Photo* image, int x, int y, PhotoPixel center) {
    V3 sum = black();
    float weights = 0;
    float diameter = 2.5f * (view.ortho ? 1 : center.depth) / view.focal + 1e-6f;
    /** Isolated impulses are common when a glossy ray hits a tiny lamp.
     * Require a matching surface before limiting the center sample. */
    float top = 0, second = 0;
    int count = 0;
    for (int j = high(0, y - 1); j <= low(screen.height - 1, y + 1); j++)
        for (int i = high(0, x - 1); i <= low(screen.width - 1, x + 1); i++) {
            if (i == x && j == y)
                continue;
            PhotoPixel q = image->raw[j * screen.width + i];
            if (!q.depth || fabsf(q.depth - center.depth) > 3 * diameter ||
                dot(center.normal, q.normal) < .82f)
                continue;
            float l = peak(q.beauty);
            second = fmaxf(second, fminf(top, l));
            top = fmaxf(top, l);
            count++;
        }
    if (count >= 4) {
        float cap = (count >= 6 ? second : top) * 1.45f + .025f;
        if (peak(center.beauty) > cap)
            center.beauty = scale(center.beauty, cap / peak(center.beauty));
    }
    float limit = (.062f + .63f * peak(center.beauty)) / sqrtf(image->samples);
    for (int j = high(0, y - 2); j <= low(screen.height - 1, y + 2); j++)
        for (int i = high(0, x - 2); i <= low(screen.width - 1, x + 2); i++) {
            PhotoPixel q = image->raw[j * screen.width + i];
            if (i == x && j == y)
                q = center;
            float normal = 1 - sat(dot(center.normal, q.normal));
            float z = (q.depth - center.depth) / diameter;
            if (!q.depth || fabsf(z) > 3 || normal > .35f)
                continue;
            V3 c = sub(center.beauty, q.beauty), a = sub(center.base, q.base);
            float space = (x - i) * (x - i) + (y - j) * (y - j);
            float delta = dot(c, c) / (limit * limit);
            float w =
                expf(-.42f * space - 24 * normal - z * z - 25 * dot(a, a)) / (1 + delta * .4f);
            sum = add(sum, scale(q.beauty, w));
            weights += w;
        }
    return weights > 0 ? scale(sum, 1 / weights) : center.beauty;
}

uint32_t photo_finish(const Photo* image, int x, int y, bool filter) {
    PhotoPixel p = image->raw[y * screen.width + x];
    V3 c = filter && p.depth ? denoise(image, x, y, p) : p.beauty;
    double r = c.x * image->exposure, g = c.y * image->exposure, b = c.z * image->exposure;
    if (view.graded)
        tenon_grade(&view.grade, (2.0 * x + 1) / screen.width - 1,
                    (2.0 * y + 1) / screen.height - 1, &r, &g, &b);
    tenon_filmic(&r, &g, &b);
    return color(vec(srgb(b), srgb(g), srgb(r)));
}
