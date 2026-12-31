#include "temporal.h"
#include "neural.h"
#include "velocity.h"

CameraHistory previous_view;

/** Geometry may move if it has a velocity field. Shade, topology, water,
 * particle and page changes still invalidate samples before reprojection. */
static bool follows(PortView* old) {
    if (view.ortho || old->ortho || tenon_port_option(ANTIALIAS) != 2)
        return false;
    float reach = fminf(.45f, .08f * fmaxf(view.focus, 1.f));
    V3 d = sub(view.eye, old->eye);
    if (dot(d, d) > reach * reach || dot(view.forward, old->forward) < .9975f ||
        dot(view.right, old->right) < .9975f || fabsf(old->focal - view.focal) > .055f * view.focal)
        return false;
    CameraHistory history = {old->eye,
                             old->forward,
                             old->right,
                             old->up,
                             old->focal / screen.width,
                             previous_view.age % 65536 + 1,
                             velocity_ready() && !memcmp(old, &view, sizeof(view))};
    old->eye = view.eye;
    old->target = view.target;
    old->forward = view.forward;
    old->right = view.right;
    old->up = view.up;
    old->focal = view.focal;
    old->focus = view.focus;
    if (memcmp(old, &view, sizeof(view)))
        return false;
    previous_view = history;
    return true;
}

bool trace_camera_change(PortView* old, bool valid, bool stable) {
    if (neural.active) {
        V3 delta = sub(old->eye, view.eye);
        bool continuous = valid && old->ortho == view.ortho && dot(delta, delta) < 16.f &&
                          dot(view.forward, old->forward) > .7f &&
                          dot(view.right, old->right) > .7f &&
                          fabsf(old->focal - view.focal) < view.focal * .25f;
        previous_view = (CameraHistory){
            old->eye,   old->forward, old->right, old->up, old->focal / screen.width,
            continuous, false};
        return false;
    }
    if (valid && !stable && follows(old))
        return false;
    /** After stopping, start a fresh, exact sequence. Each tile must converge
     * to the same samples as a camera that started at this pose. */
    bool refine = stable && !previous_view.age;
    previous_view.age = 0;
    previous_view.fixed = false;
    return refine;
}

/** Last frame's unfiltered color and inverse eye depth have been copied to
 * screen before the tile workers begin. No worker reads another's outputs. */
uint32_t trace_history(int x, int y, float depth, V3 current, float weight, V3 offset) {
    const CameraHistory* p = &previous_view;
    const int w = screen.width, h = screen.height;
    /** For a fixed camera, leave the background on a stable lattice. A
     * stationary surface can still receive a moving shadow or reflection. */
    if (p->fixed) {
        if (dot(offset, offset) == 0) {
            int k = y * w + x;
            V3 old = rgb(screen.pixels[k]), d = sub(old, current);
            /** Either branch below rounds to this exact triplet. Leave a
             * margin for binary32 rounding when a channel is near a tie. */
            if (fabsf(d.x) < .4999f && fabsf(d.y) < .4999f && fabsf(d.z) < .4999f)
                return screen.pixels[k];
            if (fabsf(screen.depth[k] - depth) > .018f * fmaxf(.001f, depth))
                return color(add(current, vec(.5f, .5f, .5f)));
            float error = fmaxf(fabsf(d.x), fmaxf(fabsf(d.y), fabsf(d.z))) / 255.f;
            float confidence = (weight < .7f ? .52f : .25f) * sat((.18f - error) / .14f);
            return color(add(mix(current, old, confidence), vec(.5f, .5f, .5f)));
        }
        weight = .45f;
    }
    float a = x + .5f - w * .5f, b = h * .5f - y - .5f;
    V3 dir =
        add(view.forward, add(scale(view.right, a / view.focal), scale(view.up, b / view.focal)));
    /** Work in inverse depth. The translation term disappears for sky pixels. */
    V3 delta = add(dir, scale(add(sub(view.eye, p->eye), offset), depth));
    float z = dot(delta, p->forward);
    uint32_t fresh = color(add(current, vec(.5f, .5f, .5f)));
    if (!(z > .001f))
        return fresh;
    float f = p->focal * w / z;
    float u = dot(delta, p->right) * f + .5f * w - .5f;
    float v = -dot(delta, p->up) * f + .5f * h - .5f;
    if (!(u >= 0 && v >= 0 && u <= w - 1 && v <= h - 1))
        return fresh;
    int i = (int)u, j = (int)v;
    float tx = u - i, ty = v - j, expected = depth / z;
    float tolerance = .018f * fmaxf(.001f, expected);
    V3 sum = vec(0, 0, 0);
    float mass = 0;
    for (int dy = 0; dy < 2 && j + dy < h; dy++)
        for (int dx = 0; dx < 2 && i + dx < w; dx++) {
            int k = (j + dy) * w + i + dx;
            if (fabsf(screen.depth[k] - expected) > tolerance)
                continue;
            float t = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty);
            sum = add(sum, scale(rgb(screen.pixels[k]), t));
            mass += t;
        }
    if (mass < .45f)
        return fresh;
    V3 older = scale(sum, 1 / mass);
    V3 c = sub(older, current);
    float change = fmaxf(fabsf(c.x), fmaxf(fabsf(c.y), fabsf(c.z))) / 255.f;
    float trust = weight * mass * sat((.36f - change) / .28f);
    return color(add(mix(current, older, trust), vec(.5f, .5f, .5f)));
}
