#include "diagnostics/capture.h"
#include <signal.h>
#include <string.h>
#include <unistd.h>

/** Only this standalone test executable raises a signal on purpose. */
__attribute__((noinline)) static int interrupt_game(void) {
    raise(SIGABRT);
    return 2;
}

int main(int argc, char** argv) {
    /** Keep the two test images distinct even on builders without libunwind headers. */
    if (argc == 2 && !strcmp(argv[1], "variant")) {
#ifdef TENON_CRASH_PC_ONLY
        return 1;
#else
        return 0;
#endif
    }
    if (argc == 2 && !strcmp(argv[1], "abort"))
        return interrupt_game();
    if (argc == 2 && !strcmp(argv[1], "location")) {
        crash_location(STDOUT_FILENO, (uintptr_t)interrupt_game);
        return 0;
    }
    return 0;
}
