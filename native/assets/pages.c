#include "page_cache.h"
#ifdef TENON_PORTABLE
#include "resources.h"
#endif

enum { STREAMS = 64 };
static TvStream streams[STREAMS];
static int64_t next_id = 1;

TvStream* tv_stream(int64_t handle) {
    if (handle <= 0)
        return NULL;
    TvStream* book = streams + handle % STREAMS;
    return book->id == handle ? book : NULL;
}
bool tv_read(TvStream* s, uint32_t offset, void* data, uint32_t n) {
#ifdef TENON_PORTABLE
    if (offset > s->embedded || n > s->embedded - offset)
        return false;
    memcpy(data, s->source + offset, n);
    return true;
#else
    return !fseek(s->file, offset, SEEK_SET) && fread(data, 1, n, s->file) == n;
#endif
}

void tenon_pages_close(int64_t handle) {
    TvStream* s = tv_stream(handle);
    if (!s)
        return;
#ifndef TENON_PORTABLE
    if (s->file)
        fclose(s->file);
#endif
    if (s->slots)
        for (unsigned i = 0; i < s->header.count; i++)
            free(s->slots[i].data);
    free(s->nodes);
    free(s->slots);
    *s = (TvStream){0};
}

/** A postorder full binary tree with unique parents is connected and acyclic.
 * Reuse the uninitialized cache metadata to check ownership and leaf counts. */
static bool directory(TvStream* s) {
    const TvHeader h = s->header;
    if (h.magic != TVG1 || !h.count || h.count > TVG_NODES || !(h.count & 1) || !h.source ||
        h.source > TVG_MAX)
        return false;
    uint32_t bytes = h.count * sizeof(TvEntry), offset = sizeof(h) + bytes;
    if (offset > h.length)
        return false;
    s->nodes = malloc(bytes);
    s->slots = calloc(h.count, sizeof(TvSlot));
    if (!s->nodes || !s->slots || !tv_read(s, sizeof(h), s->nodes, bytes) ||
        h.check != tv_check(s->nodes, bytes))
        return false;
    for (unsigned i = 0; i < h.count; i++) {
        const TvEntry* e = s->nodes + i;
        if (!tv_bounds(e) || e->offset != offset || !e->faces || e->faces > h.source ||
            !e->vertices || e->vertices > e->faces * 3 || e->mask > 7 ||
            e->length != tv_length(e) || e->length > h.length - offset)
            return false;
        offset += e->length;
        const uint32_t a = e->left, b = e->right;
        TvSlot* slot = s->slots + i;
        slot->source_faces = e->faces;
        if (a == TVG_NONE && b == TVG_NONE) {
            if (e->faces > 96)
                return false;
        } else {
            if (a >= i || b >= i || a == b || s->slots[a].pin || s->slots[b].pin)
                return false;
            s->slots[a].pin = s->slots[b].pin = 1;
            slot->source_faces = s->slots[a].source_faces + s->slots[b].source_faces;
            if (e->faces > s->nodes[a].faces + s->nodes[b].faces || slot->source_faces > h.source ||
                e->error < s->nodes[a].error || e->error < s->nodes[b].error)
                return false;
        }
    }
    if (offset != h.length || s->slots[h.count - 1].source_faces != h.source)
        return false;
    memset(s->slots, 0, sizeof(TvSlot) * h.count);
    return true;
}

static bool load(TvStream* s, const char* path) {
    long length;
#ifdef TENON_PORTABLE
    int size = 0;
    s->source = port_asset(path, &size);
    if (!s->source)
        return false;
    length = size;
    s->embedded = size;
#else
    s->file = fopen(path, "rb");
    if (!s->file || fseek(s->file, 0, SEEK_END))
        return false;
    length = ftell(s->file);
#endif
    if (length < (long)sizeof(TvHeader) || length > INT32_MAX ||
        !tv_read(s, 0, &s->header, sizeof(TvHeader)))
        return false;
#ifdef TENON_PORTABLE
    bool split = s->header.magic == TPS1;
    if (split) {
        s->header.magic = TVG1;
        if (s->header.length > INT32_MAX)
            return false;
        length = s->header.length;
    }
#endif
    if (s->header.length != length || !directory(s))
        return false;
#ifdef TENON_PORTABLE
    if (split && !tv_blocks(s))
        return false;
#endif
    const unsigned root = s->header.count - 1;
    s->epoch = 1;
    return tv_cost(s->nodes + root) <= s->budget && tv_load(s, root) == TV_READY;
}

int64_t tenon_pages_open(const char* path, int32_t kib, int32_t rate) {
    if (!path || !*path || kib < 1 || kib > 524288 || rate < 1 || rate > (int32_t)TVG_NODES ||
        next_id >= INT64_MAX / STREAMS)
        return 0;
    for (int i = 0; i < STREAMS; i++) {
        TvStream* s = streams + i;
        if (s->id)
            continue;
        s->id = next_id++ * STREAMS + i;
        s->budget = kib * 1024;
        s->remaining = s->rate = rate;
        if (load(s, path))
            return s->id;
        tenon_pages_close(s->id);
        return 0;
    }
    return 0;
}

double tenon_pages_node(int64_t handle, int32_t index, int32_t field) {
    TvStream* s = tv_stream(handle);
    if (!s || (uint32_t)index >= s->header.count)
        return -1;
    const TvEntry* n = s->nodes + index;
    if ((unsigned)field < 3)
        return n->center[field];
    if (field == 3)
        return n->radius;
    if (field == 4)
        return n->error;
    if (field == 5)
        return n->left == TVG_NONE ? -1.0 : (double)n->left;
    if (field == 6)
        return n->right == TVG_NONE ? -1.0 : (double)n->right;
    if (field == 7)
        return n->faces;
    return -1;
}

int64_t tenon_pages_metric(int64_t id, int32_t field) {
    TvStream* s = tv_stream(id);
    if (!s)
        return -1;
    const int64_t values[] = {s->header.count,
                              s->header.source,
                              s->resident,
                              s->budget,
                              s->count,
                              s->read,
                              s->bytes,
                              s->evicted,
                              s->deferred,
                              s->limited,
                              s->rate - s->remaining};
    return (unsigned)field < sizeof(values) / sizeof(*values) ? values[field] : -1;
}

int64_t tenon_pages_total(int32_t key) {
    if ((unsigned)key > 10)
        return -1;
    int64_t total = 0;
    for (int i = 0; i < STREAMS; i++)
        if (streams[i].id)
            total += tenon_pages_metric(streams[i].id, key);
    return total;
}
