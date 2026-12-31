#ifndef TENON_CRASH_CAPTURE_H
#define TENON_CRASH_CAPTURE_H
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

/** Cache build IDs at startup. Handlers never enter the dynamic loader to resolve names. */
void crash_index(void);
void crash_prepare_stack(void);
void crash_stack(int fd, void* context);
void crash_location(int fd, uintptr_t address);
void crash_write(int fd, const char* text, size_t bytes);

#endif
