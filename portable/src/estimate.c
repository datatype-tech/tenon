#include "sampling.h"
#include "trace.h"
#include "velocity.h"
#include "temporal.h"
#include "workers.h"

/** Reconstruct only the holes. The read and write sets are disjoint: a
 * worker may read its own seed, and otherwise only real ray hits. Never
 * promote an estimate to a new sample, even across partial edge tiles. */
typedef struct {
    int offset, size, left, right;
    float weight;
} Axis;

typedef struct {
    Axis x[3840], y[2160];
    int width, height, pass, age, radius;
    bool diamond, flow;
    unsigned mask[4][4];
    uint32_t *pixels, *guide;
    const float* depth;
} Estimate;

static int anchor(int i, int extent, int count, int shift) {
    int a = i * extent / count, b = (i + 1) * extent / count;
    return a + (b - a) * shift / 8;
}
static void axis(Axis* out, int extent, int count, int shift) {
    int previous = anchor(0, extent, count, shift);
    for (int i = 0; i < count; i++) {
        int start = i * extent / count, end = (i + 1) * extent / count;
        int center = start + (end - start) * shift / 8;
        int next = i + 1 < count ? anchor(i + 1, extent, count, shift) : center;
        for (int p = start; p < end; p++) {
            int a = p < center ? previous : center;
            int b = p < center ? center : next;
            float t = b > a ? (float)(p - a) / (b - a) : 0;
            out[p] = (Axis){p - start, end - start, a, b, t};
        }
        previous = center;
    }
}

static inline bool measured(const Estimate* f, int x, int y) {
    const Axis *u = f->x + x, *v = f->y + y;
    unsigned bits = f->mask[v->size - 1][u->size - 1];
    return bits & (1u << (v->offset * u->size + u->offset));
}

typedef struct {
    V3 sum, reference;
    float mass, group;
    bool excluded;
} Gather;

static inline void include(const Estimate* f, int at, float weight, float z, Gather* g) {
    if (weight == 0)
        return;
    float delta = fabsf(f->depth[at] - z);
    if (delta > .05f * fmaxf(.001f, z))
        weight *= .68f;
    g->sum = add(g->sum, scale(rgb(f->pixels[at]), weight));
    if (f->guide) {
        g->reference = add(g->reference, scale(rgb(f->guide[at]), weight));
        g->group += (f->guide[at] >> 24) * weight;
        g->excluded |= !f->guide[at];
    }
    g->mass += weight;
}

/** After two passes, offsets (1,1) and (3,3) of a 4x4 tile form a
 * square grid rotated by 45 degrees. Interpolate in that basis. Reading
 * only the immediate 3x3 neighborhood would leave isolated bright dots. */
static void diagonal(const Estimate* f, int x, int y, float z, Gather* g) {
    int u = (x + y + 2) & 3, v = (x - y) & 3;
    int left = x - (u + v) / 2, top = y - (u - v) / 2;
    for (int i = 0; i < 4; i++) {
        int a = i & 1, b = i >> 1;
        int px = left + 2 * (a + b), py = top + 2 * (a - b);
        if ((unsigned)px >= (unsigned)f->width || (unsigned)py >= (unsigned)f->height)
            continue;
        float weight = (a ? u : 4 - u) * (b ? v : 4 - v);
        include(f, py * f->width + px, weight, z, g);
    }
}

static void row(void* data, int y) {
    const Estimate* f = data;
    const Axis* v = f->y + y;
    int w = f->width;
    for (int x = 0; x < w; x++) {
        if (measured(f, x, y))
            continue;
        int at = y * w + x;
        float z = f->depth[at];
        Gather g = {0};
        if (!f->pass) {
            /** First hits form a rectilinear lattice, including at fractional
             * scales. Use their actual centers rather than nominal spacing. */
            const Axis* u = f->x + x;
            /** Uniform opaque neighborhoods are common in distant scenery.
             * If all four colors agree the depth weights cannot change the
             * rounded color. A moving sample may still need reprojection. */
            if (!f->guide && (!f->age || (previous_view.fixed && !f->pixels[at]))) {
                uint32_t c = f->pixels[v->left * w + u->left];
                if ((!f->age || c == screen.pixels[at]) && c == f->pixels[v->left * w + u->right] &&
                    c == f->pixels[v->right * w + u->left] &&
                    c == f->pixels[v->right * w + u->right]) {
                    f->pixels[at] = c;
                    continue;
                }
            }
            float a = u->weight, b = v->weight;
            include(f, v->left * w + u->left, (1 - a) * (1 - b), z, &g);
            include(f, v->left * w + u->right, a * (1 - b), z, &g);
            include(f, v->right * w + u->left, (1 - a) * b, z, &g);
            include(f, v->right * w + u->right, a * b, z, &g);
        } else if (f->diamond) {
            diagonal(f, x, y, z, &g);
        } else {
            /** Sparse mixed-size tiles can have holes with no real sample
             * one pixel away. Widen the kernel only for those early passes. */
            int r = f->radius;
            for (int j = high(0, y - r); j <= low(f->height - 1, y + r); j++)
                for (int i = high(0, x - r); i <= low(w - 1, x + r); i++) {
                    int dx = i - x, dy = j - y;
                    int weight =
                        r == 1 ? (dx && dy ? 1 : 2) : (3 - abs(dx + dy)) * (3 - abs(dx - dy));
                    if (weight > 0 && measured(f, i, j))
                        include(f, j * w + i, weight, z, &g);
                }
        }
        if (g.mass == 0)
            continue;
        if (f->guide)
            f->guide[at] =
                g.excluded ? 0 : pack_reference(scale(g.reference, 1.f / g.mass), g.group / g.mass);
        V3 c = scale(g.sum, 1.f / g.mass);
        if (f->age) {
            V3 v = f->flow && f->pixels[at] ? velocity_unpack(f->pixels[at]) : black();
            f->pixels[at] = trace_history(x, y, z, c, .82f, v);
        } else {
            f->pixels[at] = color(add(c, vec(.5f, .5f, .5f)));
        }
    }
}

void trace_estimate(TraceGrid grid, int pass, int age, uint32_t* pixels, const float* depth,
                    uint32_t* guide) {
    static Estimate f;
    f.width = grid.width;
    f.height = grid.height;
    f.pass = pass;
    f.age = age;
    f.flow = age && velocity_ready();
    f.diamond = pass == 1 && grid.width == grid.columns * 4 && grid.height == grid.rows * 4;
    f.radius = ((pass == 1 && grid.passes > 4) || (pass == 2 && grid.passes > 9)) ? 2 : 1;
    TraceOffset s = trace_shift(age);
    f.pixels = pixels;
    f.guide = guide;
    f.depth = depth;
    for (int j = 1; j <= 4; j++)
        for (int i = 1; i <= 4; i++)
            f.mask[j - 1][i - 1] = trace_mask(i, j, pass, age);
    axis(f.x, grid.width, grid.columns, s.x);
    axis(f.y, grid.height, grid.rows, s.y);
    port_parallel(grid.height, row, &f);
}
