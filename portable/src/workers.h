#ifndef TENON_WORKERS_H
#define TENON_WORKERS_H
#include <stdbool.h>
typedef void (*PortWork)(void* data, int index);

#ifdef __wasm__
static inline bool port_workers(void) {
    return false;
}
static inline void port_workers_close(void) {
}
static inline void port_parallel(int count, PortWork fn, void* data) {
    for (int i = 0; i < count; i++)
        fn(data, i);
}
#else
bool port_workers(void);
void port_workers_close(void);
void port_parallel(int count, PortWork fn, void* data);
#endif
#endif
