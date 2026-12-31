#include "arena.h"

#ifdef TENON_NO_BID_SOURCE
/** A compiler-only, native Linux installation may lack the runtime sources.
 * In that case the compiler links its own stock allocator. */
int32_t tenon_arena_supported(void) {
    return 0;
}
int32_t tenon_arena_create(void) {
    return 0;
}
int32_t tenon_arena_enter(int32_t id) {
    return 0;
}
int32_t tenon_arena_leave(int32_t id) {
    return 0;
}
int32_t tenon_arena_drop(int32_t id) {
    return 0;
}
int32_t tenon_arena_blocks(int32_t id) {
    return -1;
}
#else
/** Compile the selected BID runtime's core exactly once. LibraryScope and the
 * TLS variables are private implementation details, never ABI copies. If the
 * compiler changes them this translation unit must be reviewed at build time.
 * See BID runtime/core.c at e3975ce, bid_library_enter / bid_library_leave. */
#include <core.c>

/** Keep the checked operations and the error slot in one translation unit so
 * the compiler can inline the per-access clear, including for WebAssembly. */
#ifdef TENON_BID_BATCH
#include <collections.c>
#include <math.c>
#endif

enum { DOMAINS = 32 };
typedef struct {
    int32_t token;
    LibraryScope scope;
} Domain;

static _Thread_local struct {
    Domain slots[DOMAINS];
    LibraryScope root;
    int32_t active, next;
    int cleanup;
} pool;

static LibraryScope save(void) {
    return (LibraryScope){blocks, cleanups, last_error};
}

static void load(LibraryScope value) {
    blocks = value.blocks;
    cleanups = value.cleanups;
    last_error = value.error;
}

static Domain* domain_for(int32_t id) {
    if (id <= 0)
        return NULL;
    Domain* d = &pool.slots[id % DOMAINS];
    return d->token == id ? d : NULL;
}

static void finish(void* unused) {
    (void)unused;
    for (int i = 0; i < DOMAINS; ++i)
        if (pool.slots[i].token)
            tenon_arena_drop(pool.slots[i].token);
    pool.cleanup = 0;
}

int32_t tenon_arena_supported(void) {
    return 1;
}

int32_t tenon_arena_create(void) {
    if (pool.active)
        return 0;
    for (int i = 0; i < DOMAINS; ++i) {
        if (pool.next == INT32_MAX)
            return 0;
        ++pool.next;
        Domain* d = &pool.slots[pool.next % DOMAINS];
        if (!d->token) {
            if (!pool.cleanup) {
                bid_cleanup(finish, NULL);
                pool.cleanup = 1;
            }
            d->scope = (LibraryScope){NULL, NULL, ""};
            return d->token = pool.next;
        }
    }
    return 0;
}

int32_t tenon_arena_enter(int32_t id) {
    Domain* d = domain_for(id);
    if (!d || pool.active)
        return 0;
    pool.root = save();
    load(d->scope);
    pool.active = id;
    return 1;
}

int32_t tenon_arena_leave(int32_t id) {
    Domain* d = domain_for(id);
    if (!d || pool.active != id)
        return 0;
    d->scope = save();
    load(pool.root);
    pool.active = 0;
    return 1;
}

int32_t tenon_arena_drop(int32_t id) {
    Domain* d = domain_for(id);
    if (!d || !tenon_arena_enter(id))
        return 0;
    bid_release_arena();
    tenon_arena_leave(id);
    d->token = 0;
    return 1;
}

int32_t tenon_arena_blocks(int32_t id) {
    Domain* d = domain_for(id);
    if (!d)
        return -1;
    int n = 0;
    for (const Block* b = pool.active == id ? blocks : d->scope.blocks; b; b = b->next)
        n++;
    return n;
}
#endif
