#include "temporal.h"

CameraHistory previous_view;

// Only the camera may move. Moving objects, light edits, page swaps, water,
// particles and explicit resets invalidate the source before we get here.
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
                             previous_view.age % 65536 + 1};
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
    if (valid && !stable && follows(old))
        return false;
    // After stopping, start a fresh, exact sequence. Each tile must converge
    // to the same samples as a camera that started at this pose.
    bool refine = stable && !previous_view.age;
    previous_view.age = 0;
    return refine;
}

// Last frame's unfiltered color and inverse eye depth have been copied to
// screen before the tile workers begin. No worker reads another's outputs.
uint32_t trace_history(int x, int y, float depth, V3 current, float weight) {
    const CameraHistory* p = &previous_view;
    const int w = screen.width, h = screen.height;
    float a = x + .5f - w * .5f, b = h * .5f - y - .5f;
    V3 dir =
        add(view.forward, add(scale(view.right, a / view.focal), scale(view.up, b / view.focal)));
    // Work in inverse depth. The translation term disappears for sky pixels.
    V3 delta = add(dir, scale(sub(view.eye, p->eye), depth));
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
