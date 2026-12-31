/** Exercise real cache requests with an independent timestamp-based LRU oracle.
 * Cover I/O starvation, late first siblings, repeated instances and epoch rollover.
 */
#include "assets/page_cache.h"
#include <limits.h>
#include <stdio.h>

enum { COUNT = 127, ROOT = COUNT - 1 };
typedef struct {
    bool resident, pinned, delayed;
    unsigned age;
} Model;

static TvStream book;
static TvEntry pages[COUNT];
static TvSlot slots[COUNT];
static uint8_t bytes[256];
static Model expected[COUNT];
static unsigned seed = 94565, clock_tick, used, locked, reads, evicted, tested, deferred, limited;

static unsigned next(void) {
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    return seed;
}

TvStream* tv_stream(int64_t handle) {
    return handle == 1 ? &book : NULL;
}

int tv_payload(const TvStream* stream, uint32_t index, const uint8_t** data) {
    if (stream != &book || index >= COUNT)
        return TV_INVALID;
    *data = bytes;
    return expected[index].delayed ? TV_PENDING : TV_READY;
}

static unsigned cost(unsigned i) {
    return tv_cost(pages + i);
}

static void mark(unsigned i) {
    if (!expected[i].pinned)
        locked += cost(i);
    expected[i].pinned = true;
    expected[i].age = ++clock_tick;
}

static void discard(void) {
    unsigned victim = ROOT, oldest = UINT_MAX;
    for (unsigned i = 0; i < ROOT; ++i) {
        const Model* m = expected + i;
        if (m->resident && !m->pinned && m->age < oldest) {
            victim = i;
            oldest = m->age;
        }
    }
    if (victim == ROOT)
        abort();
    used -= cost(victim);
    expected[victim].resident = false;
    ++evicted;
}

static int request(unsigned index) {
    const unsigned pair[] = {pages[index].left, pages[index].right};
    unsigned size = locked;
    for (int j = 0; j < 2; ++j)
        if (!expected[pair[j]].pinned)
            size += cost(pair[j]);
    if (size > book.budget) {
        ++limited;
        return 0;
    }
    mark(pair[0]);
    mark(pair[1]);
    for (int j = 0; j < 2; ++j) {
        const unsigned child = pair[j];
        if (expected[child].resident)
            continue;
        if (!reads || expected[child].delayed) {
            ++deferred;
            return 0;
        }
        while (used + cost(child) > book.budget)
            discard();
        used += cost(child);
        expected[child].resident = true;
        --reads;
    }
    return 1;
}

/** Check forward order, back-links and absence of evicted or pending slots in the ring. */
static bool check(void) {
    if (book.resident != used || book.locked != locked || book.evicted != evicted ||
        book.remaining != (int)reads || book.deferred != deferred || book.limited != limited)
        return false;
    unsigned count = 0;
    for (unsigned i = 0; i < COUNT; ++i) {
        if (!!slots[i].data != expected[i].resident ||
            (slots[i].pin == book.epoch) != expected[i].pinned)
            return false;
        count += expected[i].resident;
    }
    unsigned cursor = ROOT, age = 0;
    for (unsigned n = 1; n < count; ++n) {
        const unsigned i = slots[cursor].lru.newer;
        if (i >= ROOT || slots[i].lru.older != cursor || !expected[i].resident ||
            expected[i].age <= age)
            return false;
        age = expected[i].age;
        cursor = i;
    }
    return count == book.count && slots[cursor].lru.newer == ROOT &&
           slots[ROOT].lru.older == cursor;
}

static bool simulate(void) {
    book = (TvStream){.header = {.count = COUNT},
                      .nodes = pages,
                      .slots = slots,
                      .budget = 7500,
                      .epoch = UINT32_MAX - 3};
    for (unsigned i = 0; i < COUNT; ++i) {
        TvEntry* p = pages + i;
        p->left = i > ROOT / 2 ? 2 * i - COUNT : TVG_NONE;
        p->right = i > ROOT / 2 ? p->left - 1 : TVG_NONE;
        p->faces = 1 + next() % 5;
        p->vertices = p->faces * 3;
        p->length = tv_length(p);
        p->check = tv_check(bytes, p->length);
    }
    expected[ROOT].resident = true;
    used = cost(ROOT);
    if (tv_load(&book, ROOT) != TV_READY)
        return false;
    for (unsigned round = 0; round < 3000; ++round) {
        reads = 1 + next() % 15;
        book.rate = (int)reads;
        locked = deferred = limited = 0;
        for (unsigned i = 0; i < COUNT; ++i) {
            expected[i].pinned = false;
            expected[i].delayed = next() % 9 == 0;
        }
        mark(ROOT);
        if (!tenon_pages_begin(1) || !check())
            return false;
        for (unsigned view = 0; view < 15; ++view) {
            unsigned index = ROOT;
            while (index > ROOT / 2) {
                ++tested;
                int want = request(index);
                if (tenon_pages_request(1, (int)index) != want || !check())
                    return false;
                if (!want)
                    break;
                index = next() % 2 ? pages[index].left : pages[index].right;
            }
        }
    }
    return evicted > 2000 && tested > 50000;
}

int main(void) {
    bool ok = simulate();
    for (unsigned i = 0; i < COUNT; ++i)
        free(slots[i].data);
    printf("%s | %u page requests, %u evictions\n", ok ? "OK" : "Mismatch", tested, evicted);
    return ok ? 0 : 1;
}
