/** Validate interpolation on a deforming triangle and fetch from the exact
 * sparse layout consumed by both ray-tracing compute backends. */
#include "velocity.h"
#include <stdio.h>
#define CHECK(x)                                                                                   \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "%d: %s\n", __LINE__, #x);                                             \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

enum { N = 4096 };
static Point now[N], previous[N];
static uint32_t order[N];
static PortPacket packet;

static V3 fetch(int vertex) {
    const float(*rows)[4] = packet.input[0];
    unsigned start = rows[185][0], k = vertex / 32;
    unsigned at = rows[start + k / 4][k % 4];
    if (!at)
        return vec(0, 0, 0);
    const float* p = rows[start + at + vertex % 32];
    return vec(p[0], p[1], p[2]);
}

static bool close3(V3 a, V3 b) {
    V3 d = sub(a, b);
    return dot(d, d) < 1e-12f;
}

int main(void) {
    Face face = {0, 35, N - 1};
    PhotoMesh mesh = {.points = now, .faces = &face, .count = 1};
    PhotoHit hit = {.u = .25f, .v = .5f, .id = 0};
    const V3 origin = {0};
    for (int i = 0; i < N; ++i)
        order[i] = (i * 37 + 1) % N;
    velocity_begin(N, true);
    velocity_capture(previous, now, 0, N);
    CHECK(!velocity_ready());
    now[0].data.position = vec(.25f, 0, 0);
    now[35].data.position = vec(0, -.125f, .125f);
    now[N - 1].data.position = vec(-.25f, .25f, 0);
    V3 expected = vec(.0625f, -.09375f, -.03125f);
    velocity_capture(previous, now, 0, 64);
    velocity_capture(previous, now, N - 1, N);
    CHECK(velocity_ready() && close3(velocity_hit(&mesh, hit), expected));
    packet.data[176][3] = 1;
    packet.bytes[1] = sizeof(now);
    packet.table[511][20][3] = 1.618f;
    const unsigned bytes = sizeof(packet.data) + sizeof(packet.table);
    for (int mapped = 0; mapped < 2; ++mapped) {
        packet.input[0] = packet.data;
        packet.bytes[0] = bytes;
        velocity_packet(&packet, mapped ? order : NULL);
        CHECK(packet.bytes[0] - bytes < N && packet.data[185][0] == bytes / 16);
        CHECK(!memcmp(packet.input[0], packet.data, bytes));
        for (int i = 0; i < N; ++i)
            CHECK(close3(fetch(mapped ? (int)order[i] : i), scale(now[i].data.position, -1)));
    }

    /** Changed identities, material, attributes and teleports must all cut history. */
    for (int j = 0; j < 6; ++j) {
        Point p = now[35];
        switch (j) {
        case 0:
            p.material++;
            break;
        case 1:
            p.tag++;
            break;
        case 2:
            p.data.v1 = .25f;
            break;
        case 3:
            p.data.u = .5f;
            break;
        case 4:
            p.data.position.x = 1;
            break;
        default:
            p.data.position.y = NAN;
        }
        previous[35] = p;
        velocity_begin(N, true);
        velocity_capture(previous, now, 0, N);
        CHECK(!velocity_ready());
        previous[35] = (Point){0};
    }
    for (int i = 1; i < N; ++i)
        now[i].data.position = vec(0, i * .00002f, -.2f);
    velocity_begin(N, true);
    velocity_capture(previous, now, 0, N);
    CHECK(velocity_ready());
    packet.input[0] = packet.data;
    packet.bytes[0] = bytes;
    velocity_packet(&packet, order);
    for (int i = 0; i < N; ++i)
        CHECK(close3(fetch(order[i]), scale(now[i].data.position, -1)));

    /** A vertex absent from the residency map must also disable fixed-camera
     * reconstruction, without appending a partial table to the GPU packet. */
    order[35] = N;
    packet.data[185][1] = 1;
    packet.input[0] = packet.data;
    packet.bytes[0] = bytes;
    velocity_packet(&packet, order);
    CHECK(!packet.data[176][3] && !packet.data[185][0] && !packet.data[185][1]);
    CHECK(packet.bytes[0] == bytes && packet.input[0] == packet.data);

    velocity_begin(N, false);
    velocity_capture(previous, now, 0, N);
    CHECK(!velocity_ready());
    CHECK(close3(velocity_unpack(velocity_pack(origin)), origin));
    for (int i = -5000; i <= 5000; ++i) {
        float x = i * .00015f;
        V3 p = vec(-x, x * .25f, x * .125f);
        V3 d = sub(p, velocity_unpack(velocity_pack(p)));
        CHECK(dot(d, d) < .000003f);
    }
    /** A new terrain patch moves an unrelated actor's span. */
    Point old[8] = {0}, next[10] = {0};
    for (int i = 0; i < 8; ++i) {
        old[i].tag = i < 5 ? 7 : 9;
        old[i].data.u = (float)i;
        next[i + 2] = old[i];
        next[i + 2].data.position.x = .125f;
    }
    next[0].tag = next[1].tag = 7;
    velocity_begin(10, true);
    velocity_match(old, 8, next, 10);
    V3 actor;
    CHECK(velocity_ready() && velocity_vertex(9, &actor));
    CHECK(close3(actor, vec(-.125f, 0, 0)) && !velocity_vertex(0, &actor));
    next[9].data.u = -1;
    velocity_begin(10, true);
    velocity_match(old, 8, next, 10);
    CHECK(!velocity_ready());
    next[9].data.u = 7;
    next[0].tag = 9;
    next[1].tag = 0;
    velocity_begin(10, true);
    velocity_match(old, 8, next, 10);
    CHECK(velocity_ready() && velocity_vertex(2, &actor) && !velocity_vertex(9, &actor));
    CHECK(!velocity_vertex(-1, &actor) && !velocity_vertex(10, &actor));
    velocity_drop();
    CHECK(!velocity_vertex(0, &actor));
    return 0;
}
