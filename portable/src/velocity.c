#include "velocity.h"
#include <stddef.h>

/** Sparse 32-vertex blocks. Four block addresses per directory row. Empty
 * spans cost one byte per eight vertices, no changes cost no transfer.
 * Keep storage binding 0 contiguous with camera and material parameters. */
enum { BLOCK = 32, LIMIT = 1 << 19, PREFIX = PARAMS + 512 * TABLE_WIDTH };
typedef struct {
    float (*rows)[4];
    int n, capacity, count;
} Movement;

static Movement cpu, remapped;
static bool invalid = true, moved;

static bool reserve(Movement* m, int n) {
    if (n > LIMIT)
        return false;
    if (n <= m->capacity)
        return true;
    int wanted = low(LIMIT, high(256, high(n, 2 * m->capacity)));
    void* next = realloc(m->rows, (size_t)(wanted + PREFIX) * sizeof(*m->rows));
    if (!next)
        return false;
    m->capacity = wanted;
    m->rows = next;
    return true;
}

static int row(const Movement* m, int id) {
    int block = id / BLOCK;
    return (int)m->rows[PREFIX + block / 4][block % 4];
}

static bool store(Movement* m, int id, V3 v) {
    if (!m->count) {
        m->count = (m->n + BLOCK * 4 - 1) / (BLOCK * 4);
        if (!reserve(m, m->count))
            return false;
        memset(m->rows + PREFIX, 0, m->count * sizeof(*m->rows));
    }
    int at = row(m, id);
    if (!at) {
        if (!reserve(m, m->count + BLOCK))
            return false;
        at = m->count;
        int block = id / BLOCK;
        m->rows[PREFIX + block / 4][block % 4] = (float)at;
        memset(m->rows + PREFIX + at, 0, BLOCK * sizeof(*m->rows));
        m->count += BLOCK;
    }
    m->rows[PREFIX + at + id % BLOCK][3] = 1;
    memcpy(m->rows[PREFIX + at + id % BLOCK], &v, sizeof(v));
    return true;
}

void velocity_begin(int vertices, bool track) {
    cpu.count = 0;
    cpu.n = vertices;
    invalid = !track;
    moved = false;
}

void velocity_drop(void) {
    free(cpu.rows);
    free(remapped.rows);
    cpu = remapped = (Movement){0};
    invalid = true;
}

bool velocity_ready(void) {
    return !invalid && moved;
}

static void capture(const Point* old, const Point* now, int first, int end, int base) {
    if (invalid)
        return;
    for (int i = first; i < end; i++) {
        /** UVs, material and object identity must still refer to this surface.
         * Animated normals can differ while the vertex topology stays fixed. */
        const Point *a = old + i, *b = now + i;
        V3 v = sub(a->data.position, b->data.position);
        float length2 = dot(v, v);
        moved |= length2 > 0;
        bool changed = length2 > 0 || memcmp(&a->data.normal, &b->data.normal, sizeof(V3));
        if (a->material != b->material || a->tag != b->tag ||
            memcmp(&a->data.u, &b->data.u, 4 * sizeof(float)) || !(length2 <= .5625f) ||
            (changed && !store(&cpu, base + i, v))) {
            invalid = true;
            return;
        }
    }
}

void velocity_capture(const Point* old, const Point* now, int first, int end) {
    capture(old, now, first, end, 0);
}

/** Positions of a matched object may have moved to another page or offset. */
void velocity_span(const Point* prior, const Point* current, int start, int count) {
    if (start >= 0 && count > 0 && count <= cpu.n - start)
        capture(prior, current + start, 0, count, start);
}

static V3 lookup(int id) {
    int at = row(&cpu, id);
    if (!at)
        return vec(0, 0, 0);
    const float* d = cpu.rows[PREFIX + at + id % BLOCK];
    return vec(d[0], d[1], d[2]);
}

bool velocity_vertex(int id, V3* v) {
    int at = !invalid && cpu.count && id >= 0 && id < cpu.n ? row(&cpu, id) : 0;
    if (!at) {
        *v = vec(0, 0, 0);
        return false;
    }
    const float* d = cpu.rows[PREFIX + at + id % BLOCK];
    *v = vec(d[0], d[1], d[2]);
    return d[3] != 0;
}

V3 velocity_hit(const PhotoMesh* mesh, PhotoHit hit) {
    Face f = mesh->faces[hit.id];
    if (!(row(&cpu, f.a) | row(&cpu, f.b) | row(&cpu, f.c)))
        return vec(0, 0, 0);
    V3 a = lookup(f.a), b = lookup(f.b), c = lookup(f.c);
    return add(a, add(scale(sub(b, a), hit.u), scale(sub(c, a), hit.v)));
}

static bool transfer(const uint32_t* remap, int n) {
    remapped.n = n;
    remapped.count = 0;
    for (int first = 0; first < cpu.n; first += BLOCK) {
        if (!row(&cpu, first))
            continue;
        for (int i = first; i < low(cpu.n, first + BLOCK); ++i) {
            V3 v = lookup(i);
            if (dot(v, v) > 0 && (remap[i] >= (unsigned)n || !store(&remapped, remap[i], v)))
                return false;
        }
    }
    return true;
}

void velocity_packet(PortPacket* packet, const uint32_t* remap) {
    _Static_assert(offsetof(PortPacket, table) - offsetof(PortPacket, data) == PARAMS * 16, "rows");
    packet->data[185][0] = 0;
    if (!packet->data[176][3] || !velocity_ready())
        return;
    const Movement* m = &cpu;
    if (remap) {
        if (!transfer(remap, packet->bytes[1] / sizeof(Point))) {
            packet->data[176][3] = packet->data[185][1] = 0;
            return;
        }
        m = &remapped;
    }
    const int start = packet->bytes[0] / 16;
    packet->data[185][0] = (float)start;
    float(*base)[4] = m->rows + PREFIX - start;
    memcpy(base, (const uint8_t*)packet + offsetof(PortPacket, data), packet->bytes[0]);
    packet->input[0] = base;
    packet->bytes[0] += m->count * 16;
}

/** Store the seed's world displacement only in unmeasured cells. The
 * estimate pass consumes this value before replacing it with a color. */
static const float gain[] = {131072, 16384, 2048, 512};
static unsigned encode(float v) {
    return (unsigned)(512.5f + v);
}
uint32_t velocity_pack(V3 v) {
    float a = fmaxf(fabsf(v.x), fmaxf(fabsf(v.y), fabsf(v.z)));
    if (a == 0)
        return 0;
    unsigned band = a <= .0038f ? 0 : a <= .031f ? 1 : a <= .249f ? 2 : 3;
    v = scale(v, gain[band]);
    return (band << 30) | (encode(v.x) << 20) | (encode(v.y) << 10) | encode(v.z);
}
V3 velocity_unpack(uint32_t code) {
    if (!code)
        return vec(0, 0, 0);
    return scale(vec((int)(code >> 20 & 1023) - 512, (int)(code >> 10 & 1023) - 512,
                     (int)(code & 1023) - 512),
                 1 / gain[code >> 30]);
}
