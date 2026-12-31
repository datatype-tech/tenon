#include "render/layers.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define REQUIRE(x)                                                                                 \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "%d: %s\n", __LINE__, #x);                                             \
            exit(1);                                                                               \
        }                                                                                          \
    } while (0)

static uint32_t state = 0xfac712e9u;
static uint32_t next(void) {
    state ^= state << 13;
    state ^= state >> 17;
    state ^= state << 5;
    return state;
}

/** An independent edge oracle using signed interpolation from the destination color. */
static uint8_t mix(int from, int to, int a) {
    int delta = (to - from) * a;
    return from + (delta < 0 ? delta - 127 : delta + 127) / 255;
}

static void paint(HudQueue* q, uint8_t* rgb, uint8_t* mask) {
    unsigned left = next() % q->width, top = next() % q->height;
    unsigned right = left + 1 + next() % (q->width - left);
    unsigned bottom = top + 1 + next() % (q->height - top);
    unsigned kind = next() % 3, color = next();
    uint32_t* payload = hud_add(q, left, top, right, bottom, kind, color);
    REQUIRE(payload);
    uint32_t n = 0;
    for (unsigned y = top; y < bottom; y++) {
        for (unsigned x = left; x < right; x++, n++) {
            unsigned pixel = y * q->width + x;
            unsigned v = kind == HUD_BITMAP ? next() : color;
            unsigned a = kind == HUD_GLYPH ? next() % 256 : v >> 24;
            if (kind == HUD_BITMAP)
                payload[n] = v;
            if (kind == HUD_GLYPH)
                payload[n / 4] |= a << (8 * (n % 4));
            mask[pixel] = mix(mask[pixel], 255, a);
            for (int i = 0; i < 3; ++i) {
                uint8_t* p = rgb + 3 * pixel + i;
                *p = mix(*p, (v >> (16 - 8 * i)) & 255, a);
            }
        }
    }
}

/** Each tile must contain exactly the draws intersecting it in the original order. */
static void links(const HudQueue* q) {
    const uint32_t* d = q->data;
    for (unsigned i = 0; i < q->tiles; i++) {
        unsigned link = d[i], x = (i % q->columns) * HUD_TILE, y = (i / q->columns) * HUD_TILE;
        for (unsigned j = q->tiles; j < q->size; j = d[j + 4]) {
            REQUIRE(j + 5 < q->size && d[j + 4] > j && d[j + 4] <= q->size);
            if ((d[j] & 65535) >= x + HUD_TILE || (d[j] >> 16) >= y + HUD_TILE ||
                (d[j + 1] & 65535) <= x || (d[j + 1] >> 16) <= y)
                continue;
            REQUIRE(link && link < q->size - 1 && d[link] == j);
            link = d[link + 1];
        }
        REQUIRE(!link);
    }
}

int main(void) {
    HudQueue q = {0};
    REQUIRE(!hud_reset(&q, 0, 1) && !hud_reset(&q, 32769, 1));
    for (unsigned i = 0; i < 64; i++) {
        unsigned w = i ? next() % 257 + 1 : 1, h = i ? next() % 133 + 1 : 1;
        REQUIRE(hud_reset(&q, w, h));
        unsigned n = w * h;
        uint8_t *expect = malloc(4 * n), *actual = malloc(4 * n);
        REQUIRE(expect && actual);
        for (unsigned j = 0; j < 4 * n; j++)
            expect[j] = next();
        memcpy(actual, expect, 4 * n);
        for (unsigned j = 0; j < 256; ++j)
            paint(&q, expect, expect + 3 * n);
        links(&q);
        hud_replay(&q, actual, actual + 3 * n);
        REQUIRE(!memcmp(expect, actual, 4 * n));
        free(actual);
        free(expect);
    }
    REQUIRE(hud_reset(&q, 4096, 4096));
    REQUIRE(hud_add(&q, 0, 0, 2, 2, HUD_SOLID, 0xff123456u));
    unsigned before = q.size;
    REQUIRE(!hud_add(&q, 0, 0, 4096, 4096, HUD_BITMAP, 0));
    REQUIRE(!hud_add(&q, -1, 0, 1, 1, HUD_SOLID, 0));
    REQUIRE(!hud_add(&q, 0, 0, 2, 2, 3, 0));
    REQUIRE(q.size == before && q.draws == 1);
    links(&q);
    hud_free(&q);
    hud_free(&q);
    puts("16384 mixed HUD draws, coverage, tile order and allocation bounds verified");
    return 0;
}
