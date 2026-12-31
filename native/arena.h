#ifndef TENON_ARENA_H
#define TENON_ARENA_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Main-thread lifetime domains for self-contained BID objects. The caller
 * must stop all users of a domain and dispose native handles before drop.
 * No pointers, callbacks or borrowed lists are exchanged with the host. */
int32_t tenon_arena_supported(void);
int32_t tenon_arena_create(void);
int32_t tenon_arena_enter(int32_t id);
int32_t tenon_arena_leave(int32_t id);
int32_t tenon_arena_drop(int32_t id);
int32_t tenon_arena_blocks(int32_t id);

#ifdef __cplusplus
}
#endif
#endif
