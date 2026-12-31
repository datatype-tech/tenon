/** Replay only the scheduled copies, then traverse every remapped GPU face.
 * No graphics driver required. Exercise interleaved indexed and paged geometry. */
#include "resident.h"
#include "slots.h"
#include "assets/page_pressure.h"
#include <stdio.h>
#include <string.h>

#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "line %d: %s\n", __LINE__, #expr);                                     \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)
static Point gpu[PAGE_POINTS * 4 + 9];
static unsigned written, serial;
static uint64_t binding;
static PagePlan result;

static int frame(int a, int b, uint32_t slots, int repeated) {
    Point p[18] = {0};
    Face faces[7] = {{0, 1, 2},   {1, 0, 2},    {3, 4, 5},   {6, 7, 8},
                     {9, 10, 11}, {12, 13, 14}, {15, 16, 17}};
    for (int i = 0; i < 18; ++i) {
        p[i].tag = i;
        p[i].material = i < 3 ? -1 : i < 9 ? a : i < 12 ? 0 : i < 15 ? b : 4;
    }
    port_reset_resident();
    /** Same lookup key, different data. Hits require exact equality. */
    CHECK(port_record_pages(2, 2, slots, 12));
    CHECK(port_record_pages(5, 1, slots, 12));
    if (!repeated)
        ++serial;
    PortPacket packet = {
        .geometry = serial, .input = {NULL, p, faces}, .bytes = {0, sizeof(p), sizeof(faces)}};
    CHECK(port_schedule_pages(&packet, binding));
    result = packet.pool;
    CHECK(result.active == 2 && result.active <= result.resident);
    CHECK(result.resident <= result.capacity && result.capacity <= result.budget);
    CHECK(packet.bytes[1] <= sizeof(gpu));
    written = 0;
    for (uint32_t i = 0; i < result.count; ++i) {
        const PageSpan w = result.writes[i];
        CHECK(w.bytes && w.start + w.bytes <= packet.bytes[1]);
        memcpy((uint8_t*)gpu + w.start, (const uint8_t*)packet.input[1] + w.start, w.bytes);
        written += w.bytes;
    }
    const Face* mapped = packet.input[2];
    for (int i = 0; i < 7; ++i) {
        CHECK(!memcmp(gpu + mapped[i].a, p + faces[i].a, sizeof(Point)));
        CHECK(!memcmp(gpu + mapped[i].b, p + faces[i].b, sizeof(Point)));
        CHECK(!memcmp(gpu + mapped[i].c, p + faces[i].c, sizeof(Point)));
    }
    return 0;
}

static int pressure(void) {
    const uint64_t slot = TV_SLOT_BYTES;
    TvPressure p = {0}, other = {0};
    CHECK(tv_admit(&p, 0) == TV_MAX_SLOTS);
    tv_measure(&p, slot * 13, slot * 24, slot * 9, slot * 5);
    CHECK(p.fixed == slot * 19 && p.ordinary == slot * 4);
    CHECK(tv_admit(&p, 0) == 9);
    CHECK(tv_admit(&p, 23 * 6) == 4);
    p.budget = slot * 60;
    p.usage = slot * 41;
    CHECK(tv_admit(&p, 0) == 3);
    p.usage = UINT64_MAX;
    CHECK(tv_admit(&p, 0) == 1);
    CHECK(tv_admit(&other, 0) == TV_MAX_SLOTS);
    p.usage = 0;
    for (int i = 0; i < 100; ++i)
        CHECK(tv_admit(&p, 0) == 1);
    for (int i = 1; i <= 30; ++i) {
        p.usage = i == 17 ? 17 * slot : 0;
        tv_measure(&p, slot * 13, slot * 24, slot * 9, slot * 5);
        CHECK(tv_admit(&p, 0) == (i < 30 ? 1 : 6));
    }
    CHECK(tv_admit(&p, 1) == 1);
    p.budget = 0;
    CHECK(tv_admit(&p, 0) == 9);
    tv_measure(&p, 100, 7000, 7000, 400);
    CHECK(tv_admit(&p, 0) == 1);
    return 0;
}

int main(void) {
    CHECK(pressure() == 0);
    CHECK(frame(1, 2, 3, 0) == 0 && result.hits == 0 && written == 18 * sizeof(Point));
    CHECK(frame(1, 2, 3, 1) == 0 && result.hits == 2 && written == 0);
    CHECK(frame(1, 3, 3, 0) == 0 && result.hits == 1 && result.evictions == 0);
    CHECK(frame(1, 2, 3, 0) == 0 && result.hits == 2 && written == 9 * sizeof(Point));
    CHECK(frame(8, 2, 3, 0) == 0 && result.hits == 1 && result.evictions == 1);
    CHECK(frame(1, 2, 3, 0) == 0 && result.hits == 2);
    CHECK(frame(1, 2, 2, 0) == 0 && result.capacity == 2 && result.hits == 0);
    CHECK(frame(9, 2, 2, 0) == 0 && result.hits == 1 && result.evictions == 1);
    port_reset_resident();
    CHECK(!port_record_pages(0, 33, 1, 1));
    CHECK(port_record_pages(0, 33, 2, 1));
    CHECK(!port_record_pages(33, 1, 2, 2));
    binding = (PAGE_POINTS * 2 + 9) * sizeof(Point);
    CHECK(frame(9, 2, 4096, 0) == 0 && result.capacity == 2);
    PortPacket packet = {.bytes = {0, 18 * sizeof(Point)}};
    CHECK(!port_schedule_pages(&packet, binding - 1));
    /** Packed page slots have a different vertex order. Do not patch them
     * on the first unpaged image or if the producer skipped an upload. */
    port_reset_resident();
    packet.geometry = serial + 1;
    packet.motion.previous = serial;
    CHECK(port_schedule_pages(&packet, 0) && !packet.motion.previous);
    uint32_t before = packet.geometry;
    packet.geometry = serial + 2;
    packet.motion.previous = serial + 1;
    CHECK(port_schedule_pages(&packet, 0) && before && packet.motion.previous == before);
    packet.geometry = serial + 4;
    packet.motion.previous = serial + 3;
    CHECK(port_schedule_pages(&packet, 0) && !packet.motion.previous);
    port_free_resident();
    return 0;
}
