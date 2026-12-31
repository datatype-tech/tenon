#ifndef TENON_PAGE_LRU_H
#define TENON_PAGE_LRU_H
#include "page_cache.h"

/** The permanently resident root is the list sentinel. It needs no separate allocation.
 * Its newer link points to the oldest evictable candidate. Only resident slots are linked.
 */
static inline void tv_unlink(TvSlot* slots, uint32_t i) {
    const TvLinks link = slots[i].lru;
    slots[link.older].lru.newer = link.newer;
    slots[link.newer].lru.older = link.older;
}

/** Link a newly decoded slot. Opening the root initializes an empty ring. */
static inline void tv_append(TvStream* book, uint32_t i) {
    const uint32_t root = book->header.count - 1;
    TvSlot* slots = book->slots;
    if (i == root) {
        slots[root].lru = (TvLinks){root, root};
        return;
    }
    const uint32_t end = slots[root].lru.older;
    slots[i].lru = (TvLinks){end, root};
    slots[end].lru.newer = slots[root].lru.older = i;
}

/** Every hit moves to the end, including repeated requests from other instances. */
static inline void tv_recent(TvStream* book, uint32_t i) {
    const uint32_t root = book->header.count - 1;
    if (i != root && book->slots[i].lru.newer != root) {
        tv_unlink(book->slots, i);
        tv_append(book, i);
    }
}

/** All pages pinned in the current epoch form the newest suffix. If the oldest
 * page is pinned, no page is eligible. The root always remains resident.
 */
static inline bool tv_evict(TvStream* book) {
    const uint32_t root = book->header.count - 1;
    const uint32_t victim = book->slots[root].lru.newer;
    if (victim == root || book->slots[victim].pin == book->epoch)
        return false;
    tv_unlink(book->slots, victim);
    free(book->slots[victim].data);
    book->slots[victim] = (TvSlot){0};
    book->resident -= tv_cost(book->nodes + victim);
    --book->count;
    ++book->evicted;
    return true;
}
#endif
