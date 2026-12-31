#include "workers.h"
#ifndef __wasm__
#include <stdlib.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
typedef HANDLE Thread;
typedef CONDITION_VARIABLE Cond;
static SRWLOCK lock = SRWLOCK_INIT;
static void enter(void) {
    AcquireSRWLockExclusive(&lock);
}
static void leave(void) {
    ReleaseSRWLockExclusive(&lock);
}
static void wait_for(Cond* cond) {
    SleepConditionVariableSRW(cond, &lock, INFINITE, 0);
}
static void wake(Cond* cond) {
    WakeAllConditionVariable(cond);
}
static int cores(void) {
    SYSTEM_INFO info;
    GetSystemInfo(&info);
    return (int)info.dwNumberOfProcessors;
}
#define TENON_WORKER DWORD WINAPI
#define TENON_COND CONDITION_VARIABLE_INIT
#else
#include <pthread.h>
#include <unistd.h>
typedef pthread_t Thread;
typedef pthread_cond_t Cond;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static void enter(void) {
    pthread_mutex_lock(&lock);
}
static void leave(void) {
    pthread_mutex_unlock(&lock);
}
static void wait_for(Cond* cond) {
    pthread_cond_wait(cond, &lock);
}
static void wake(Cond* cond) {
    pthread_cond_broadcast(cond);
}
static int cores(void) {
    return (int)sysconf(_SC_NPROCESSORS_ONLN);
}
#define TENON_WORKER void*
#define TENON_COND PTHREAD_COND_INITIALIZER
#endif

enum { MAX_HELPERS = 7 };
static Cond work = TENON_COND, done = TENON_COND;
static Thread threads[MAX_HELPERS];
static int helpers, cursor, end, running;
static PortWork action;
static void* context;
static bool started, closing;

/** The frame owner is the only producer. Assign one region at a time and
 * leave the lock before touching pixels. No callback dispatches another job. */
static void consume(void) {
    while (cursor < end) {
        int i = cursor++;
        running++;
        leave();
        action(context, i);
        enter();
        if (!--running && cursor == end)
            wake(&done);
    }
}
static TENON_WORKER worker(void* arg) {
    (void)arg;
    enter();
    while (!closing) {
        if (cursor == end)
            wait_for(&work);
        else
            consume();
    }
    leave();
    return 0;
}
bool port_workers(void) {
    if (started)
        return helpers > 0;
    started = true;
    int n = cores();
    const char* env = getenv("TENON_SOFTWARE_THREADS");
    if (env && env[0] >= '1' && env[0] <= '8' && env[1] == 0)
        n = env[0] - '0';
    while (helpers < n - 1 && helpers < MAX_HELPERS) {
#ifdef _WIN32
        threads[helpers] = CreateThread(NULL, 0, worker, NULL, 0, NULL);
        if (!threads[helpers])
            break;
#else
        if (pthread_create(threads + helpers, NULL, worker, NULL) != 0)
            break;
#endif
        helpers++;
    }
    return helpers > 0;
}
void port_parallel(int count, PortWork fn, void* data) {
    if (!helpers || count < 2) {
        for (int i = 0; i < count; i++)
            fn(data, i);
        return;
    }
    enter();
    cursor = 0;
    end = count;
    action = fn;
    context = data;
    wake(&work);
    consume();
    while (running)
        wait_for(&done);
    leave();
}
void port_workers_close(void) {
    if (!started)
        return;
    enter();
    closing = true;
    wake(&work);
    leave();
    for (int i = 0; i < helpers; i++) {
#ifdef _WIN32
        WaitForSingleObject(threads[i], INFINITE);
        CloseHandle(threads[i]);
#else
        pthread_join(threads[i], NULL);
#endif
    }
    helpers = 0;
    started = closing = false;
}
#else
#include <stdlib.h>
#include <stdint.h>
/** Called on the owner instance before play. Each sibling gets a separate
 * downward-growing C stack. The arena and all allocations remain on the owner. */
__attribute__((export_name("tenon_worker_stack"))) uint32_t worker_stack(void) {
    const uint32_t bytes = 512 * 1024;
    void* data = malloc(bytes + 16);
    return data ? ((uint32_t)data + bytes) & ~15u : 0;
}
#endif
