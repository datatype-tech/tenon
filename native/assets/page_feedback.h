#ifndef TENON_PAGE_FEEDBACK_H
#define TENON_PAGE_FEEDBACK_H
#include <stdint.h>
#include <stdlib.h>

/** One bit for every logical TVT2 page, independent of its current physical location.
 * A frame may outlive its source atlas. Only the render thread owns references, while
 * any number of workers can mark pages before the next planning barrier. */
enum { TVT_MAX_PAGES = 262144, TVT_MARK_WORDS = TVT_MAX_PAGES / 32 };
typedef struct PageFeedback {
    uint32_t marks[TVT_MARK_WORDS];
    uint32_t words, owners;
} PageFeedback;

static inline void page_feedback_bind(PageFeedback** owner, PageFeedback* next) {
    if (next)
        ++next->owners;
    if (*owner && !--(*owner)->owners)
        free(*owner);
    *owner = next;
}

/** Avoid a contended read-modify-write once another sample has marked the page. */
static inline void page_sample(PageFeedback* feedback, uint32_t id) {
    if (!feedback || id >= TVT_MAX_PAGES)
        return;
    uint32_t* word = feedback->marks + id / 32;
    uint32_t mask = 1u << (id & 31);
#if defined(__clang__) || defined(__GNUC__)
    if (!(__atomic_load_n(word, __ATOMIC_RELAXED) & mask))
        __atomic_fetch_or(word, mask, __ATOMIC_RELAXED);
#else
    *word |= mask;
#endif
}

/** Merge device results after the corresponding queue has completed. */
static inline void page_feedback_merge(PageFeedback* feedback, const uint32_t* data) {
    for (uint32_t i = 0; i < feedback->words; ++i)
        feedback->marks[i] |= data[i];
}
#endif
