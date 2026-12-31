#include "assets/land_edges.h"
#undef NDEBUG
#include <assert.h>
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

/** Encode ownership in the normal and previous pose to check the shared motion guide. */
static void strip(LandEdges* field, int side, int cells, int owner, double start, double end) {
    for (int i = cells; i >= 0; --i) {
        LandKnot point = {.at = i * (LAND_UNIT / cells),
                          .p = {0, 0, start + (end - start) * i / cells},
                          .n = {0, owner, 0},
                          .previous = {0, 0, owner + 2}};
        assert(land_push(&field->strip[side], point));
        if (!(i % 8))
            assert(land_push(&field->strip[side], point));
    }
}

static void divided(void) {
    LandEdges coarse = {0}, left = {0}, right = {0}, duplicate = {0};
    strip(&coarse, 2, 8, 4, 0, 8);
    strip(&left, 0, 64, 2, 0, 4);
    strip(&right, 0, 16, 1, 8, 4);
    strip(&duplicate, 0, 8, 3, 4, 8);
    assert(!land_span(&coarse, 4, &left, 2, 0, 0, 3, 0, 8));
    assert(!land_span(&coarse, 4, &left, 2, 0, -1, 1, 0, 8));
    assert(!land_span(&coarse, 4, &left, 2, 0, 0, 4, 8, 0));
    assert(!coarse.links && !left.links);
    assert(land_span(&coarse, 4, &left, 2, 0, 0, 4, 0, 8));
    assert(land_span(&coarse, 4, &right, 1, 0, 8, 4, 0, 8));
    assert(!land_span(&coarse, 4, &duplicate, 3, 0, 4, 8, 0, 8));
    assert(coarse.added == 72 && coarse.links == 2 && !left.added && !right.added);
    const LandKnot* point = land_lookup(&coarse, LAND_UNIT, LAND_UNIT / 2);
    assert(point && point->n[1] == 1 && point->previous[2] == 3);
    assert(point == land_lookup(&left, 0, LAND_UNIT));
    assert(point == land_lookup(&right, 0, LAND_UNIT));
    for (int i = 0; i < 8; ++i) {
        LandRun run =
            land_between(&coarse, 2, LAND_UNIT - LAND_EIGHTH, i * LAND_EIGHTH, LAND_EIGHTH);
        assert(run.count == (i < 4 ? 15 : 3) && run.stride == -1);
        for (int j = 0; j < run.count; ++j) {
            LandKnot knot = run.start[j * run.stride];
            assert(knot.p[2] == i + (double)(run.count - j) / (run.count + 1));
            assert(knot.at == knot.p[2] * LAND_EIGHTH);
        }
    }
    land_reset(&coarse);
    land_reset(&left);
    land_reset(&right);
    land_reset(&duplicate);
}

static void precision(void) {
    LandEdges a = {0}, b = {0};
    strip(&a, 1, 8, 2, 0, 8);
    strip(&b, 3, 8, 3, 1, 0);
    LandKnot tiny = {.at = LAND_UNIT - 8, .p = {0, 0, 1.0 / LAND_EIGHTH}};
    assert(land_push(&b.strip[3], tiny));
    assert(land_span(&a, 2, &b, 3, 1, 0, 1, 8, 0));
    LandRun run = land_between(&a, 1, 0, LAND_UNIT - LAND_EIGHTH, LAND_EIGHTH);
    assert(run.start && run.count == 8 && run.start->at == 1 && run.stride == 1);
    assert(a.links == 1 && a.added == 8 && b.added == 0);
    land_reset(&a);
    land_reset(&b);
}

static int gcd(int x, int y) {
    return y ? gcd(y, x % y) : x;
}

/** Compare both sorted strips with a uniform-grid oracle for every offset and orientation. */
static void ratio(int a0, int a1, int b0, int b1, int na, int nb) {
    LandEdges a = {0}, b = {0};
    const int da = a1 - a0, db = b1 - b0;
    const double scale = (double)da / db;
    strip(&a, 2, na, 1, 0, 8);
    strip(&b, 0, nb, 2, a0 - b0 * scale, a0 + (8 - b0) * scale);
    assert(land_span(&a, 1, &b, 2, 0, a0, a1, b0, b1));
    const int x = na / 8 * abs(da), y = nb / 8 * abs(db), shared = gcd(x, y);
    assert(a.added == y - shared && b.added == x - shared);
    const LandStrip *s = &a.strip[2], *t = &b.strip[0];
    assert(s->count == na + 1 + a.added && t->count == nb + 1 + b.added);
    const int i = land_lower(s, a0 * LAND_EIGHTH);
    const int j = land_lower(t, b0 * LAND_EIGHTH);
    for (int p = 0; p <= x + y - shared; ++p) {
        const LandKnot* left = s->data + i + (da > 0 ? p : -p);
        const LandKnot* right = t->data + j + (db > 0 ? p : -p);
        assert((int64_t)(left->at - a0 * LAND_EIGHTH) * db ==
               (int64_t)(right->at - b0 * LAND_EIGHTH) * da);
        assert(!memcmp(left->p, right->p, sizeof(left->p)));
        assert(!memcmp(left->previous, right->previous, sizeof(left->previous)));
        assert(!memcmp(left->n, right->n, sizeof(left->n)));
        assert(fabs(left->p[2] - (double)left->at / LAND_EIGHTH) < 1e-12);
    }
    for (int k = 1; k < s->count; ++k)
        assert(s->data[k - 1].at < s->data[k].at);
    for (int k = 1; k < t->count; ++k)
        assert(t->data[k - 1].at < t->data[k].at);
    land_reset(&a);
    land_reset(&b);
}

/** A single finest-level step must survive an odd 3:7 remapping in both directions. */
static void finest(int offset) {
    LandEdges a = {0}, b = {0};
    strip(&a, 1, 8, 3, 0, 8);
    strip(&b, 3, 8, 1, 0, 24.0 / 7.0);
    LandKnot knot = {.at = offset, .p = {0, 0, 3.0 * offset / (7.0 * LAND_EIGHTH)}};
    assert(land_push(&b.strip[3], knot));
    bool ok = land_span(&a, 3, &b, 1, 1, 0, 3, 0, 7);
    assert(ok == (offset % 7 == 0));
    if (ok) {
        const LandKnot* match = land_lookup(&a, offset / 7 * 3, LAND_UNIT);
        assert(match && match->p[2] == knot.p[2]);
    } else {
        assert(!a.links && !b.links && !a.strip[1].linked && !b.strip[3].linked);
    }
    land_reset(&a);
    land_reset(&b);
}

int main(void) {
    for (int a0 = 0; a0 <= 8; ++a0)
        for (int a1 = 0; a1 <= 8; ++a1)
            for (int b0 = 0; b0 <= 8; ++b0)
                for (int b1 = 0; b1 <= 8; ++b1)
                    if (a0 != a1 && b0 != b1) {
                        ratio(a0, a1, b0, b1, 8, 32);
                        ratio(a0, a1, b0, b1, 64, 16);
                    }
    finest(LAND_UNIT / (1 << 20));
    finest(1);
    for (int i = 0; i < 20; ++i) {
        divided();
        precision();
    }
    return 0;
}
