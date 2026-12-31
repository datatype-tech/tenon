#include "hold.h"
#include "scene_delta.h"
#include "trace.h"
#include "velocity.h"

static HeldRay* rays;
static int capacity;
static bool active, warm;
static TraceGrid grid;
static V3 center, radius;

void hold_release(void) {
    free(rays);
    rays = NULL;
    capacity = 0;
    active = warm = false;
}

static V3 abs3(V3 a) {
    return vec(fabsf(a.x), fabsf(a.y), fabsf(a.z));
}

static void expand(V3 p, V3* lo, V3* hi) {
    *lo = vec(fminf(lo->x, p.x), fminf(lo->y, p.y), fminf(lo->z, p.z));
    *hi = vec(fmaxf(hi->x, p.x), fmaxf(hi->y, p.y), fmaxf(hi->z, p.z));
}

/** A skinned vertex can drag the far edge of a triangle across a ray.
 * Enclose ALL corners of each affected triangle at both endpoints. */
static bool bounds(void) {
    const Writes* spans = motion_faces();
    V3 lo = vec(1e30f, 1e30f, 1e30f), hi = scale(lo, -1);
    int tested = 0;
    for (unsigned r = 0; r < spans->count; r++) {
        PageSpan s = spans->spans[r];
        tested += s.bytes;
        if (tested > 200000)
            return false;
        for (unsigned i = s.start; i < s.start + s.bytes; ++i) {
            Face f = world.faces[i];
            int v[] = {f.a, f.b, f.c};
            V3 motion[3];
            bool dirty = false;
            for (int j = 0; j < 3; j++)
                dirty |= velocity_vertex(v[j], &motion[j]);
            if (!dirty)
                continue;
            for (int j = 0; j < 3; j++) {
                V3 p = world.points[v[j]].data.position;
                expand(p, &lo, &hi);
                expand(add(p, motion[j]), &lo, &hi);
            }
        }
    }
    if (!(lo.x <= hi.x))
        return false;
    center = scale(add(lo, hi), .5f);
    /** Cover the origin bias of secondary rays as well as floating point
     * error in reconstructing a previous corner from its displacement. */
    const PhotoNode* scene = world.nodes;
    float span = fmaxf(peak(abs3(scene->lo)), peak(abs3(scene->hi)));
    float pad = .001f + 1.2e-5f * fmaxf(peak(abs3(view.eye)), span);
    radius = add(scale(sub(hi, lo), .5f), vec(pad, pad, pad));
    return true;
}

void hold_gpu(PortPacket* p) {
    p->data[186][3] = 0;
    if (p->data[185][1] && trace_quality < 2 && trace_unchanged && p->motion.previous && bounds()) {
        memcpy(p->data[186], &center, sizeof(center));
        memcpy(p->data[187], &radius, sizeof(radius));
        p->data[186][3] = 1;
    }
}

void hold_prepare(TraceGrid next, bool fixed) {
    int n = next.rows * next.columns;
    warm = active && fixed && trace_unchanged && motion_packet().previous &&
           next.rows == grid.rows && next.columns == grid.columns && next.width == grid.width &&
           next.height == grid.height && bounds();
    grid = next;
    active = false;
    if (!fixed || n > (1 << 19))
        return;
    if (n > capacity) {
        HeldRay* p = realloc(rays, n * sizeof(*rays));
        if (!p)
            return;
        capacity = n;
        rays = p;
    }
    active = true;
}

HeldRay* hold_slot(int x, int y) {
    if (!active)
        return NULL;
    int col = ((x + 1) * grid.columns - 1) / grid.width;
    int row = ((y + 1) * grid.rows - 1) / grid.height;
    return &rays[row * grid.columns + col];
}

/** Separating axis test against the entire line. False positives just
 * re-run the normal traversal. Check the light paths as well as the eye. */
static bool crosses(V3 origin, V3 d) {
    V3 t = sub(center, origin);
    if ((fabsf(t.x) > radius.x && t.x * d.x < 0) || (fabsf(t.y) > radius.y && t.y * d.y < 0) ||
        (fabsf(t.z) > radius.z && t.z * d.z < 0))
        return false;
    V3 k = abs3(cross(t, d)), a = abs3(d);
    return k.x <= a.y * radius.z + a.z * radius.y && k.y <= a.z * radius.x + a.x * radius.z &&
           k.z <= a.x * radius.y + a.y * radius.x;
}

bool hold_matches(const HeldRay* saved, PhotoRay ray) {
    if (!warm || crosses(ray.start, ray.dir))
        return false;
    if (saved->hit.id != HELD_LIGHT)
        return true;
    V3 origin = add(ray.start, scale(ray.dir, saved->hit.t));
    for (int i = 0; i < view.lights; i++) {
        Lamp a = view.light[i];
        if (a.kind && !trace_quality)
            continue;
        if (crosses(origin, a.kind ? sub(a.p, origin) : scale(a.d, -1)))
            return false;
    }
    return true;
}
