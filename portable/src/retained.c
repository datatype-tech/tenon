#include "geometry.h"
#include "retained.h"
#include "render/projection.h"

/** The stream is append-only between port_begin_geometry and port_resolve.
 * Thus a range at exactly the same two cursors has not yet been overwritten.
 * Reuse only a complete range from the immediately preceding submission.
 * No hash collisions, no second transformed mesh and no dependence on names. */
typedef struct {
    double pose[12];
    uint64_t model;
    uint32_t tag;
    int material, kind, detail, mapping;
    float scale;
} Key;

typedef struct {
    Key key;
    uint64_t generation;
    bool kept;
    int vertex, face, vertices, faces;
} Range;
static Range* ranges;
static int capacity, next, retained;
static uint64_t generation;
static Range* pending;

void port_drop_ranges(void) {
    free(ranges);
    ranges = NULL;
    capacity = next = retained = 0;
    pending = NULL;
}

void port_begin_ranges(void) {
    if (++generation == 0) {
        port_drop_ranges();
        ++generation;
    }
    pending = NULL;
    next = retained = 0;
}

int port_reused_faces(void) {
    return retained;
}

bool port_next_kept(int* cursor, Kept* out) {
    while (*cursor < next) {
        const Range* r = ranges + (*cursor)++;
        if (r->kept && r->generation == generation) {
            *out = (Kept){r->vertex, r->face, r->vertices, r->faces};
            return true;
        }
    }
    return false;
}

static bool recall(const Key* key) {
    /** Bound the metadata even for many tiny props. Larger scenes can still
     * submit the rest normally. An interrupted recording can never be a hit. */
    pending = NULL;
    if (next == capacity) {
        if (capacity >= 4096)
            return false;
        int size = capacity ? capacity * 2 : 64;
        Range* fresh = realloc(ranges, size * sizeof(Range));
        if (!fresh)
            return false;
        memset(fresh + capacity, 0, (size - capacity) * sizeof(Range));
        ranges = fresh;
        capacity = size;
    }
    Range* r = &ranges[next++];
    int v = port_vertex_count(), f = port_count();
    if (r->generation && r->generation == generation - 1 && r->vertex == v && r->face == f &&
        !memcmp(&r->key, key, sizeof(Key)) && port_advance(r->vertices, r->faces)) {
        r->generation = generation;
        r->kept = true;
        retained += r->faces;
        return true;
    }
    r->kept = false;
    r->generation = 0;
    r->key = *key;
    r->vertex = v;
    r->face = f;
    pending = r;
    return false;
}

int32_t tenon_port_remember(void) {
    if (pending) {
        pending->vertices = port_vertex_count() - pending->vertex;
        pending->faces = port_count() - pending->face;
        if (pending->vertices > 0 && pending->faces > 0)
            pending->generation = generation;
        pending = NULL;
    }
    return 1;
}

bool port_model_range(int material, uint32_t tag, int start, int end, uint64_t revision,
                      const float matrices[2][12]) {
    /** Indexed vertices carry authored UVs, independent of material mapping. */
    Key key = {.model = revision, .tag = tag, .material = material, .kind = start, .detail = end};
    _Static_assert(sizeof(key.pose) == 24 * sizeof(float), "model transform key");
    memcpy(key.pose, matrices, sizeof(key.pose));
    return recall(&key);
}

int32_t tenon_port_primitive(int32_t object, int32_t material, int32_t shape, int32_t segments,
                             double xx, double xy, double xz, double ox, double yx, double yy,
                             double yz, double oy, double zx, double zy, double zz, double oz) {
    if ((unsigned)material >= view.materials || shape < 1 || shape > 8)
        return -1;
    const Paint* m = view.paint + material;
    Key key = {.pose = {xx, xy, xz, ox, yx, yy, yz, oy, zx, zy, zz, oz},
               .tag = port_surface_tag(object),
               .material = material,
               .kind = -shape,
               .detail = segments};
    /** Purely optical edits do not move the primitive. Projected maps and
     * unprojected wood change the stored coordinates, so include them. */
    if (m->pattern && m->pattern->kind == 2)
        key.mapping = 1;
    for (int slot = 0; m->texture && slot < MAP_COUNT; slot++) {
        if (m->texture[slot].flags & MAP_PROJECT) {
            key.mapping = needs_chart(m->texture) ? 3 : 2;
            key.scale = m->scale;
            break;
        }
    }
    return recall(&key);
}
