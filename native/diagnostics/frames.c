#define _GNU_SOURCE
#include "capture.h"
#include <ucontext.h>

#if defined(__has_include)
#if __has_include(<libunwind.h>) && !defined(TENON_CRASH_PC_ONLY)
#define UNW_LOCAL_ONLY
#include <libunwind.h>
#include <dlfcn.h>
#include <string.h>

static int (*start)(unw_cursor_t*, unw_context_t*, int);
static int (*advance)(unw_cursor_t*);
static int (*reg)(unw_cursor_t*, int, unw_word_t*);

#define SPELL(x) #x
#define SYMBOL(x) SPELL(x)

/** Resolve optional local unwinding before installing handlers. The game still starts when
 * libunwind is missing and records the interrupted instruction in that case. */
void crash_prepare_stack(void) {
    void* lib = dlopen("libunwind.so.8", RTLD_NOW | RTLD_LOCAL);
    if (!lib)
        return;
    void* function = dlsym(lib, SYMBOL(unw_init_local2));
    memcpy(&start, &function, sizeof(start));
    function = dlsym(lib, SYMBOL(unw_step));
    memcpy(&advance, &function, sizeof(advance));
    function = dlsym(lib, SYMBOL(unw_get_reg));
    memcpy(&reg, &function, sizeof(reg));
}

static void callers(int fd, void* context) {
    unw_cursor_t cursor;
    if (!start || !advance || !reg || start(&cursor, context, UNW_INIT_SIGNAL_FRAME) < 0)
        return;
    for (unsigned i = 1; i < 64 && advance(&cursor) > 0; ++i) {
        unw_word_t ip;
        if (reg(&cursor, UNW_REG_IP, &ip) < 0 || !ip)
            break;
        /** A return address points just beyond the call site. */
        crash_location(fd, (uintptr_t)ip - 1);
    }
}
#endif
#endif

#ifndef UNW_LOCAL_ONLY
void crash_prepare_stack(void) {}
#endif

/** Write the faulting PC first so even an interrupted unwind leaves a useful report. */
void crash_stack(int fd, void* context) {
    const ucontext_t* signal_frame = context;
#if defined(__x86_64__)
    uintptr_t pc = (uintptr_t)signal_frame->uc_mcontext.gregs[REG_RIP];
#elif defined(__aarch64__)
    uintptr_t pc = signal_frame->uc_mcontext.pc;
#else
#error Unsupported Linux architecture
#endif
    crash_location(fd, pc);
#ifdef UNW_LOCAL_ONLY
    callers(fd, context);
#endif
}
