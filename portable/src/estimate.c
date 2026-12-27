#include "sampling.h"
#include "draw.h"
#include "temporal.h"
#include "workers.h"

// Reconstruct only the holes. The read and write sets are disjoint: a
// worker may read its own seed, and otherwise only real ray hits. Never
// promote an estimate to a new sample, even across partial edge tiles.
typedef struct {
    int offset, size, left, right;
    float weight;
} Axis;

typedef struct {
    Axis x[3840], y[2160];
    int width, height, pass, age;
    unsigned mask[4][4];
    uint32_t* pixels;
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

static inline void include(const Estimate* f, int at, float weight, float z, V3* sum, float* mass) {
    float delta = fabsf(f->depth[at] - z);
    if (delta > .05f * fmaxf(.001f, z))
        weight *= .68f;
    *sum = add(*sum, scale(rgb(f->pixels[at]), weight));
    *mass += weight;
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
        float mass = 0;
        V3 c = vec(0, 0, 0);
        if (!f->pass) {
            // First hits form a rectilinear lattice, including at fractional
            // scales. Use their actual centers rather than nominal spacing.
            const Axis* u = f->x + x;
            float a = u->weight, b = v->weight;
            include(f, v->left * w + u->left, (1 - a) * (1 - b), z, &c, &mass);
            include(f, v->left * w + u->right, a * (1 - b), z, &c, &mass);
            include(f, v->right * w + u->left, (1 - a) * b, z, &c, &mass);
            include(f, v->right * w + u->right, a * b, z, &c, &mass);
        } else {
            // Densify around the newly traced offsets. A seed survives at
            // isolated pixels until a ray lands in their neighborhood.
            for (int j = high(0, y - 1); j <= low(f->height - 1, y + 1); j++)
                for (int i = high(0, x - 1); i <= low(w - 1, x + 1); i++)
                    if (measured(f, i, j))
                        include(f, j * w + i, (i == x || j == y) ? 1.f : .5f, z, &c, &mass);
            float prior = fmaxf(0.f, 1.75f - mass);
            c = add(c, scale(rgb(f->pixels[at]), prior));
            mass += prior;
        }
        c = scale(c, 1.f / mass);
        f->pixels[at] =
            f->age ? trace_history(x, y, z, c, .82f) : color(add(c, vec(.5f, .5f, .5f)));
    }
}

void trace_estimate(TraceGrid grid, int pass, int age, uint32_t* pixels, const float* depth) {
    static Estimate f;
    f.width = grid.width;
    f.height = grid.height;
    f.pass = pass;
    f.age = age;
    TraceOffset s = trace_shift(age);
    f.pixels = pixels;
    f.depth = depth;
    for (int j = 1; j <= 4; j++)
        for (int i = 1; i <= 4; i++)
            f.mask[j - 1][i - 1] = trace_mask(i, j, pass, age);
    axis(f.x, grid.width, grid.columns, s.x);
    axis(f.y, grid.height, grid.rows, s.y);
    port_parallel(grid.height, row, &f);
}
