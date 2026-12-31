#include "client.h"

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
typedef struct {
    CRITICAL_SECTION lock;
    CONDITION_VARIABLE event;
    bool queued, stop;
} Worker;
static void lock(Worker* w) {
    EnterCriticalSection(&w->lock);
}
static void unlock(Worker* w) {
    LeaveCriticalSection(&w->lock);
}
static void wait_for_work(Worker* w) {
    SleepConditionVariableCS(&w->event, &w->lock, INFINITE);
}
static void signal_work(Worker* w) {
    WakeConditionVariable(&w->event);
}
static void release(Worker* w) {
    DeleteCriticalSection(&w->lock);
}
#else
#include <pthread.h>
typedef struct {
    pthread_mutex_t lock;
    pthread_cond_t event;
    bool queued, stop;
} Worker;
static void lock(Worker* w) {
    pthread_mutex_lock(&w->lock);
}
static void unlock(Worker* w) {
    pthread_mutex_unlock(&w->lock);
}
static void wait_for_work(Worker* w) {
    pthread_cond_wait(&w->event, &w->lock);
}
static void signal_work(Worker* w) {
    pthread_cond_signal(&w->event);
}
static void release(Worker* w) {
    pthread_cond_destroy(&w->event);
    pthread_mutex_destroy(&w->lock);
}
#endif

/** A retiring worker can still be finishing a bounded transfer. Count those
 * too, so opening/closing endpoints rapidly cannot spawn unbounded threads. */
static atomic_int active;
#ifdef _WIN32
static DWORD WINAPI work(void* opaque) {
#else
static void* work(void* opaque) {
#endif
    Client* c = opaque;
    Worker* w = c->worker;
    lock(w);
    for (;;) {
        while (!w->queued && !w->stop)
            wait_for_work(w);
        if (w->stop)
            break;
        w->queued = false;
        unlock(w);
        /** Publish the response only after all bytes are in owned storage. */
        c->status = net_transfer(c);
        lock(w);
    }
    unlock(w);
    net_release(c);
    release(w);
    free(w);
    free(c);
    atomic_fetch_sub(&active, 1);
    return 0;
}

bool net_start(Client* c) {
    if (atomic_load(&active) >= NET_CLIENTS * 2)
        return false;
    Worker* w = c->worker = calloc(1, sizeof(Worker));
    if (!w)
        return false;
    atomic_fetch_add(&active, 1);
#ifdef _WIN32
    InitializeCriticalSection(&w->lock);
    InitializeConditionVariable(&w->event);
    HANDLE thread = CreateThread(NULL, 0, work, c, 0, NULL);
    if (thread) {
        CloseHandle(thread);
        return true;
    }
    release(w);
#else
    if (!pthread_mutex_init(&w->lock, NULL)) {
        if (pthread_cond_init(&w->event, NULL))
            pthread_mutex_destroy(&w->lock);
        else {
            pthread_t thread;
            if (!pthread_create(&thread, NULL, work, c)) {
                pthread_detach(thread);
                return true;
            }
            release(w);
        }
    }
#endif
    atomic_fetch_sub(&active, 1);
    free(w);
    return false;
}
void net_send(Client* c) {
    Worker* w = c->worker;
    lock(w);
    w->queued = true;
    signal_work(w);
    unlock(w);
}
void net_poll(Client* c) {
    (void)c;
}
void net_stop(Client* c) {
    Worker* w = c->worker;
    lock(w);
    w->stop = true;
    signal_work(w);
    unlock(w);
    /** The worker now owns c. Close never waits for the peer. */
}
