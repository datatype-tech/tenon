#include "render/dlss_plan.h"
#include "render/vulkan/projection.h"
#include <stdio.h>

static bool identity(Matrix a) {
    for (int i = 0; i < 16; ++i)
        if (!(fabsf(a.m[i] - (i % 5 == 0)) < 0.0001f))
            return false;
    return true;
}

static bool camera(bool ortho) {
    Camera c = {.origin = {1, 2, 3, ortho},
                .right = {0, 0, -2, 0},
                .up = {0, 1, 0, 0},
                .forward = {1, 0, 0, 0},
                .lens = {0, 0, 1, 11}};
    Projection a, b;
    if (!projection(c, &a) || !identity(multiply(a.clip, a.inverse_clip)) ||
        !identity(multiply(a.view, a.inverse_view)) || !identity(reproject(&a, &a)))
        return false;
    c.origin.z -= 1;
    if (!projection(c, &b) || !identity(multiply(reproject(&a, &b), reproject(&b, &a))))
        return false;
    Matrix screen = multiply(a.view, a.clip);
    float depth = 5;
    float expected = ortho ? .4f : .88f;
    float w = (c.origin.x + depth) * screen.m[3] + screen.m[15];
    float z = (c.origin.x + depth) * screen.m[2] + screen.m[14];
    if (fabsf(z / w - expected) > 1e-6f || fabsf(screen.m[8] + .5f) > 1e-6f)
        return false;
    c.lens.z = 11;
    if (projection(c, &a))
        return false;
    c.lens.z = 1;
    c.up.y = NAN;
    return !projection(c, &a);
}

static bool dimensions(void) {
    for (int i = 0; i < 256; i++) {
        bool sr = !i || i == 'J' || i == 'K' || i == 'L' || i == 'M';
        bool rr = !i || i == 'D' || i == 'E' || i == 'F';
        if (dlss_hint(false, i) != sr || dlss_hint(true, i) != rr)
            return false;
    }
    unsigned widths[] = {1280, 1114, 960, 640, 1920};
    for (unsigned i = 0; i < 5; ++i)
        if (dlss_mode(widths[i], 1920) != i + 1)
            return false;
    DlssRange fixed = {.w = 1104, .h = 622};
    unsigned w = 0, h = 0;
    if (!dlss_size(fixed, 1920, 1080, &w, &h) || w != 1104 || h != 622)
        return false;
    --h;
    if (dlss_size(fixed, 1920, 1080, &w, &h))
        return false;
    DlssRange dynamic = {1104, 622, 960, 540, 1280, 720};
    if (!dlss_size(dynamic, 1920, 1080, &w, &h))
        return false;
    w = 1281;
    return !dlss_size(dynamic, 1920, 1080, &w, &h) &&
           !dlss_size((DlssRange){0}, 1920, 1080, &w, &h);
}

int main(void) {
    if (!dimensions() || !camera(false) || !camera(true)) {
        fprintf(stderr, "Projection, camera reprojection or DLSS sizing failed\n");
        return 1;
    }
    return 0;
}
