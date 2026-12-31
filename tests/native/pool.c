#include "render/cpu/pool.h"
#include <sched.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>

static atomic_uint indexer, errors;
static Frame* seen[FILM_MAX_LANES];
static Frame source[2];

/** Scratch must be private to one participant, and the entire group must finish before reuse. */
static void check(Frame* frame, Frame* scratch, unsigned parity) {
    unsigned i = atomic_fetch_add_explicit(&indexer, 1, memory_order_relaxed);
    if (i >= FILM_MAX_LANES || !scratch || frame != &source[parity] || frame == scratch) {
        atomic_fetch_add(&errors, 1);
        return;
    }
    seen[i] = scratch;
    if (!scratch->bvh)
        scratch->bvh = calloc(1, 16);
    if (!scratch->bvh || scratch->revision + 1 != frame->revision)
        atomic_fetch_add(&errors, 1);
    scratch->revision = frame->revision;
    if ((frame->revision + i) % 5 == 0)
        sched_yield();
    if (frame->revision != scratch->revision)
        atomic_fetch_add(&errors, 1);
}

static void odd(Frame* frame, Frame* scratch) {
    check(frame, scratch, 1);
}

static void even(Frame* frame, Frame* scratch) {
    check(frame, scratch, 0);
}

static bool test(FilmPool** pool, unsigned lanes, unsigned turns) {
    for (unsigned epoch = 1; epoch <= turns; ++epoch) {
        unsigned parity = epoch % 2;
        Frame* frame = &source[parity];
        frame->revision = epoch;
        atomic_store(&indexer, 0);
        unsigned count = film_run(pool, frame, lanes, parity ? odd : even);
        if (!count || count > lanes || count != atomic_load(&indexer) || atomic_load(&errors))
            return false;
        for (unsigned i = 0; i < count; i++) {
            if (seen[i]->revision != epoch)
                return false;
            for (unsigned j = 0; j < i; ++j)
                if (seen[i] == seen[j])
                    return false;
        }
    }
    return true;
}

int main(void) {
    FilmPool* pool = NULL;
    if (film_run(NULL, source, 1, odd) || film_run(&pool, NULL, 1, odd) ||
        film_run(&pool, source, 0, odd) || film_run(&pool, source, FILM_MAX_LANES + 1, odd) ||
        film_run(&pool, source, 2, NULL) || pool)
        return 1;
    unsigned sizes[] = {1, 4, 2, 8, 3, 1, 2, 4};
    for (unsigned i = 0; i < 8; ++i) {
        if (!test(&pool, sizes[i], 512)) {
            fprintf(stderr, "Film epoch check failed for %u lanes\n", sizes[i]);
            film_stop(pool);
            return 1;
        }
    }
    film_stop(pool);
    film_stop(NULL);
    return 0;
}
