#include "page_cache.h"

static void pin(TvStream* s, unsigned i) {
    TvSlot* slot = s->slots + i;
    if (slot->pin != s->epoch) {
        s->locked += tv_cost(s->nodes + i);
        slot->pin = s->epoch;
    }
    slot->touch = ++s->clock;
}

static bool evict(TvStream* s) {
    uint32_t victim = TVG_NONE;
    for (unsigned i = 0; i + 1 < s->header.count; i++) {
        const TvSlot* p = s->slots + i;
        if (p->data && p->pin != s->epoch &&
            (victim == TVG_NONE || p->touch < s->slots[victim].touch))
            victim = i;
    }
    if (victim == TVG_NONE)
        return false;
    free(s->slots[victim].data);
    s->slots[victim] = (TvSlot){0};
    s->resident -= tv_cost(s->nodes + victim);
    --s->count;
    ++s->evicted;
    return true;
}

static bool decode(const TvEntry* n, TvSlot* slot, const uint8_t* p) {
    for (unsigned i = 0; i < n->vertices; i++) {
        TvVertex* q = slot->data + i;
        memcpy(q->p, p, 12);
        p += 12;
        if (n->mask & 1) {
            memcpy(q->n, p, 12);
            p += 12;
        }
        if (n->mask & 2) {
            memcpy(q->uv, p, 8);
            p += 8;
        }
        if (n->mask & 4) {
            memcpy(q->uv + 2, p, 8);
            p += 8;
        }
        for (int j = 0; j < 3; j++)
            if (!isfinite(q->p[j]) || !isfinite(q->n[j]))
                return false;
        for (int j = 0; j < 4; j++)
            if (!isfinite(q->uv[j]))
                return false;
    }
    unsigned width = tv_width(n->vertices);
    for (unsigned i = 0; i < n->faces * 3; i++, p += width) {
        uint32_t key = 0;
        memcpy(&key, p, width);
        if (key >= n->vertices)
            return false;
        slot->faces[i] = key;
    }
    return true;
}

int tv_load(TvStream* s, uint32_t index) {
    const TvEntry* n = s->nodes + index;
    TvSlot* slot = s->slots + index;
#ifdef TENON_PORTABLE
    // A missing network block must not allocate a slot or evict its parent.
    const uint8_t* source = NULL;
    int state = tv_payload(s, index, &source);
    if (state != TV_READY)
        return state;
#endif
    uint32_t cost = tv_cost(n);
    while (s->resident + cost > s->budget)
        if (!evict(s))
            return TV_INVALID;
    slot->data = calloc(1, cost);
    if (!slot->data)
        return TV_INVALID;
    slot->faces = (uint32_t*)(slot->data + n->vertices);
#ifdef TENON_PORTABLE
    bool ok = true;
#else
    uint8_t* source = malloc(n->length);
    bool ok = source && tv_read(s, n->offset, source, n->length);
#endif
    ok = ok && tv_check(source, n->length) == n->check && decode(n, slot, source);
#ifndef TENON_PORTABLE
    free(source);
#endif
    if (!ok) {
        free(slot->data);
        *slot = (TvSlot){0};
        return TV_INVALID;
    }
    s->read++;
    s->bytes += n->length;
    s->resident += cost;
    ++s->count;
    return TV_READY;
}

int32_t tenon_pages_begin(int64_t handle) {
    TvStream* s = tv_stream(handle);
    if (!s)
        return 0;
    if (++s->epoch == 0) {
        for (unsigned i = 0; i < s->header.count; i++)
            s->slots[i].pin = 0;
        s->epoch = 1;
    }
    s->deferred = s->limited = s->locked = 0;
    s->remaining = s->rate;
    s->matrices = 0;
    pin(s, s->header.count - 1);
    return 1;
}

int32_t tenon_pages_request(int64_t handle, int32_t index) {
    TvStream* s = tv_stream(handle);
    if (!s || (uint32_t)index >= s->header.count || s->slots[index].pin != s->epoch ||
        !s->slots[index].data)
        return -1;
    const TvEntry* n = s->nodes + index;
    if (n->left == TVG_NONE)
        return -1;
    unsigned children[2] = {n->left, n->right};
    uint32_t required = 0;
    for (int i = 0; i < 2; i++)
        if (s->slots[children[i]].pin != s->epoch)
            required += tv_cost(s->nodes + children[i]);
    // An accepted pair owns space for both pages. Keep the parent intact
    // for any other instance and while waiting for next frame's I/O budget.
    if (s->locked + required > s->budget) {
        s->limited++;
        return 0;
    }
    for (int i = 0; i < 2; i++)
        pin(s, children[i]);
    for (int i = 0; i < 2; i++) {
        uint32_t child = children[i];
        if (s->slots[child].data)
            continue;
        if (s->remaining == 0) {
            s->deferred++;
            return 0;
        }
        int state = tv_load(s, child);
        if (state == TV_INVALID)
            return -1;
        if (state == TV_PENDING) {
#ifdef __wasm__
            // Siblings may span two content blocks. Issue both requests
            // before the next tick, without decoding beyond the page budget.
            if (!i)
                tv_prefetch(s, children[1]);
#endif
            s->deferred++;
            return 0;
        }
        --s->remaining;
    }
    return 1;
}
