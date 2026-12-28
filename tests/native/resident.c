// Replay only the scheduled copies, then traverse every remapped GPU face.
// No graphics driver required. Exercise interleaved indexed and paged geometry.
#include "resident.h"
#include "slots.h"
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
    // Same lookup key, different data. Hits require exact equality.
    CHECK(port_record_pages(2, 2, slots, 12));
    CHECK(port_record_pages(5, 1, slots, 12));
    if (!repeated)
        ++serial;
    PortPacket packet = {
        .geometry = serial, .input = {NULL, p, faces}, .bytes = {0, sizeof(p), sizeof(faces)}};
    CHECK(port_schedule_pages(&packet));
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

int main(void) {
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
    port_free_resident();
    return 0;
}
