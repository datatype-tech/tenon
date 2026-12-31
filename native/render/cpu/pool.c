#include "pool.h"
#include <pthread.h>
#include <stdlib.h>

/** Only the private frame and BVH shell are owned. Geometry and output buffers are borrowed. */
typedef struct {
    FilmPool* pool;
    Frame* view;
    pthread_t thread;
} Lane;

struct FilmPool {
    pthread_mutex_t lock;
    pthread_cond_t start, done;
    bool closing;
    unsigned requested, workers, busy;
    uint64_t epoch;
    Frame* source;
    ShadeFilm shade;
    Lane lanes[];
};

static void* work(void* arg) {
    Lane* lane = arg;
    FilmPool* pool = lane->pool;
    uint64_t seen = 0;
    pthread_mutex_lock(&pool->lock);
    for (;;) {
        while (!pool->closing && seen == pool->epoch)
            pthread_cond_wait(&pool->start, &pool->lock);
        if (pool->closing)
            break;
        seen = pool->epoch;
        pthread_mutex_unlock(&pool->lock);
        pool->shade(pool->source, lane->view);
        pthread_mutex_lock(&pool->lock);
        if (--pool->busy == 0)
            pthread_cond_signal(&pool->done);
    }
    pthread_mutex_unlock(&pool->lock);
    return NULL;
}

void film_stop(FilmPool* pool) {
    if (!pool)
        return;
    pthread_mutex_lock(&pool->lock);
    pool->closing = true;
    pthread_cond_broadcast(&pool->start);
    pthread_mutex_unlock(&pool->lock);
    for (unsigned i = 1; i <= pool->workers; i++)
        pthread_join(pool->lanes[i].thread, NULL);
    for (unsigned i = 0; i <= pool->workers; i++) {
        Frame* view = pool->lanes[i].view;
        free(view->bvh);
        free(view);
    }
    pthread_cond_destroy(&pool->done);
    pthread_cond_destroy(&pool->start);
    pthread_mutex_destroy(&pool->lock);
    free(pool);
}

static FilmPool* create(unsigned lanes) {
    FilmPool* pool = calloc(1, sizeof(*pool) + lanes * sizeof(Lane));
    if (!pool)
        return NULL;
    pool->requested = lanes;
    if (pthread_mutex_init(&pool->lock, NULL))
        goto fail;
    if (pthread_cond_init(&pool->start, NULL))
        goto free_lock;
    if (pthread_cond_init(&pool->done, NULL))
        goto free_start;
    pool->lanes[0].view = calloc(1, sizeof(Frame));
    if (!pool->lanes[0].view)
        goto free_done;
    for (unsigned i = 1; i < lanes; ++i) {
        Lane* lane = pool->lanes + i;
        lane->pool = pool;
        lane->view = calloc(1, sizeof(Frame));
        if (!lane->view || pthread_create(&lane->thread, NULL, work, lane)) {
            free(lane->view);
            break;
        }
        ++pool->workers;
    }
    return pool;
free_done:
    pthread_cond_destroy(&pool->done);
free_start:
    pthread_cond_destroy(&pool->start);
free_lock:
    pthread_mutex_destroy(&pool->lock);
fail:
    free(pool);
    return NULL;
}

/** Publish a frame once. The epoch also wakes a new worker that missed the first broadcast. */
unsigned film_run(FilmPool** owner, Frame* source, unsigned lanes, ShadeFilm shade) {
    if (!owner || !source || !shade || !lanes || lanes > FILM_MAX_LANES)
        return 0;
    FilmPool* pool = *owner;
    if (!pool || pool->requested != lanes) {
        film_stop(pool);
        pool = *owner = create(lanes);
        if (!pool)
            return 0;
    }
    pthread_mutex_lock(&pool->lock);
    pool->source = source;
    pool->shade = shade;
    pool->busy = pool->workers;
    ++pool->epoch;
    pthread_cond_broadcast(&pool->start);
    pthread_mutex_unlock(&pool->lock);

    shade(source, pool->lanes[0].view);
    pthread_mutex_lock(&pool->lock);
    while (pool->busy)
        pthread_cond_wait(&pool->done, &pool->lock);
    pthread_mutex_unlock(&pool->lock);
    return pool->workers + 1;
}
