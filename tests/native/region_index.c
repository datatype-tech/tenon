#include "regions.h"
#include <math.h>
#include <stdio.h>

#define VERIFY(expr)                                                                               \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%d: %s\n", __LINE__, #expr);                                          \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

typedef struct {
    double x, z, radius;
} Zone;
static Zone zones[1024];

/** Preserve the declaration order of the original linear query for independent comparison. */
static int reference(int count, double x, double z, int prior) {
    int best = -1;
    double score = 1e300;
    for (int i = 0; i < count; ++i) {
        double dx = x - zones[i].x, dz = z - zones[i].z;
        double d = dx * dx + dz * dz;
        if (d > zones[i].radius * zones[i].radius)
            continue;
        double value = i == prior ? d * 0.9 : d;
        if (value < score) {
            best = i;
            score = value;
        }
    }
    return best;
}

static int setup(int64_t id, int count) {
    for (int i = 0; i < count; ++i) {
        Zone c = {i % 32 * 8.0, i / 32 * 8.0, 5.8 + (i % 5) / 10.0};
        if (i % 17 == 3)
            c = zones[i - 3];
        if (i % 61 == 11)
            c.radius = 140;
        zones[i] = c;
        VERIFY(tenon_regions_bounds(id, i, count, c.x, c.z, c.radius));
        if (i + 1 < count)
            VERIFY(tenon_regions_locate(id, c.x, c.z, i) == -1);
    }
    return 0;
}

int main(void) {
    int64_t id = tenon_regions_open(64, 1);
    VERIFY(id > 0 && !tenon_regions_bounds(id, 0, 1025, 0, 0, 1));
    VERIFY(!tenon_regions_bounds(id, 0, 2, 1, NAN, 1));
    VERIFY(!tenon_regions_bounds(id, 0, 2, 1, 0, INFINITY));
    VERIFY(!tenon_regions_bounds(id, 1, 2, 0, 0, 1));
    VERIFY(tenon_regions_bounds(id, 0, 2, -5, 0, 6));
    VERIFY(!tenon_regions_bounds(id, 1, 3, 5, 0, 6));
    VERIFY(tenon_regions_bounds(id, 1, 2, 5, 0, 6));
    VERIFY(!tenon_regions_bounds(id, 1, 2, 5, 0, 6));
    VERIFY(tenon_regions_locate(id, 0, 0, -1) == 0);
    VERIFY(tenon_regions_locate(id, -0.02, 0, 1) == 1);
    VERIFY(tenon_regions_locate(id, 11, 0, 0) == 1);
    VERIFY(tenon_regions_locate(id, nextafter(11, INFINITY), 0, 0) == -1);
    VERIFY(tenon_regions_locate(id, INFINITY, 0, 0) == -1);
    VERIFY(tenon_regions_locate(id, 0, NAN, 0) == -1);
    tenon_regions_close(id);
    VERIFY(tenon_regions_locate(id, 0, 0, 0) == -1);
    const int sizes[] = {1, 7, 8, 9, 16, 17, 31, 32, 33, 65, 129, 257, 513, 1023, 1024};
    int queries = 0;
    for (unsigned k = 0; k < sizeof(sizes) / sizeof(*sizes); ++k) {
        int count = sizes[k];
        id = tenon_regions_open(64, 1);
        VERIFY(id > 0 && setup(id, count) == 0);
        int prior = -1;
        for (int i = 0; i < 20000; ++i) {
            double x = ((i * 25591) % 27400) * 0.01 - 10.0;
            double z = ((i * 9343) % 26700) * 0.01 - 8.0;
            if (i < count) {
                x = zones[i].x + zones[i].radius;
                z = zones[i].z;
            }
            int index = tenon_regions_locate(id, x, z, prior);
            VERIFY(index == reference(count, x, z, prior));
            prior = index;
            ++queries;
        }
        tenon_regions_close(id);
    }
    printf("Matched %d circular queries against declaration-order search\n", queries);
    return 0;
}
