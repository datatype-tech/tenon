#ifndef TENON_TEXTRANSFER_H
#define TENON_TEXTRANSFER_H
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

/** Texture offsets are compacted whenever whole mip levels come or go.
 * Ranges are in bytes, sorted by destination and do not overlap. */
typedef struct {
    uint32_t src, dst, bytes;
} TexKeep;
typedef struct {
    const TexKeep* ranges;
    uint32_t count, previous, bytes;
} TexDelta;
typedef struct {
    uint32_t written, copied;
} TexTraffic;

static inline bool tex_matches(TexDelta plan, uint32_t previous, uint32_t size) {
    return plan.count && plan.previous && plan.previous == previous && plan.bytes == size;
}

/** Do not double the maximum texture binding while an old allocation is
 * retained by a submission. Above this cap upload after releasing it. */
static inline bool tex_pair(TexDelta plan, uint32_t size) {
    return (uint64_t)plan.bytes + size <= 128 * 1024 * 1024;
}

/** For a newly allocated GPU buffer copy retained ranges from its predecessor.
 * An in-place update only skips ranges whose byte offsets have not moved.
 * UINT32_MAX denotes a host write into a gap from the new CPU shadow. */
typedef void (*TextureWrite)(void* ctx, uint32_t src, uint32_t dst, uint32_t bytes);
static inline TexTraffic tex_apply(TexDelta plan, uint32_t size, bool fresh, TextureWrite write,
                                   void* ctx) {
    TexTraffic result = {0};
    uint32_t start = 0;
    for (uint32_t i = 0; i < plan.count; ++i) {
        TexKeep r = plan.ranges[i];
        if (!fresh && r.src != r.dst)
            continue;
        if (r.dst > start) {
            write(ctx, UINT32_MAX, start, r.dst - start);
            result.written += r.dst - start;
        }
        if (fresh) {
            write(ctx, r.src, r.dst, r.bytes);
            result.copied += r.bytes;
        }
        start = r.dst + r.bytes;
    }
    if (start < size) {
        write(ctx, UINT32_MAX, start, size - start);
        result.written += size - start;
    }
    return result;
}
#endif
