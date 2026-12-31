#define _GNU_SOURCE
#include "capture.h"
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#if defined(__aarch64__)
#define ARCH "aarch64"
#else
#define ARCH "x86_64"
#endif

typedef struct {
    int id;
    const char* header;
    size_t length;
} Failure;

#define TITLE(name) "TENON-CRASH 1 " ARCH " " name "\n"
#define FAILURE(s) {s, TITLE(#s), sizeof(TITLE(#s)) - 1}
static const Failure signals[] = {FAILURE(SIGABRT), FAILURE(SIGILL), FAILURE(SIGFPE),
                                  FAILURE(SIGSEGV), FAILURE(SIGBUS)};
static int directory = -1;
static char filename[96];
static _Alignas(16) unsigned char alternate[96 * 1024];
static atomic_flag recording = ATOMIC_FLAG_INIT;

void crash_write(int fd, const char* text, size_t bytes) {
    while (bytes) {
        ssize_t n = write(fd, text, bytes);
        if (n < 0 && errno == EINTR)
            continue;
        if (n <= 0)
            return;
        bytes -= (size_t)n;
        text += n;
    }
}

/** Preserve the terminating signal for launchers. Do no symbol lookup or stdio in a handler. */
static void record(int signum, siginfo_t* detail, void* context) {
    (void)detail;
    if (!atomic_flag_test_and_set(&recording)) {
        int fd = openat(directory, filename, O_WRONLY | O_CLOEXEC | O_CREAT | O_EXCL | O_NOFOLLOW,
                        S_IRUSR | S_IWUSR);
        if (fd >= 0) {
            for (size_t i = 0; i < sizeof(signals) / sizeof(*signals); ++i)
                if (signals[i].id == signum)
                    crash_write(fd, signals[i].header, signals[i].length);
            crash_stack(fd, context);
            crash_write(fd, "END\n", 4);
            close(fd);
        }
    }
    if (raise(signum) != 0)
        _exit(128 + signum);
}

/** Explicitly enabled on test machines. Respect signal dispositions owned by a hosting app. */
__attribute__((constructor)) static void begin(void) {
    const char* path = getenv("TENON_CRASH_DIR");
    if (!path || !*path || getuid() != geteuid() || getgid() != getegid())
        return;
    if (*path == '/')
        directory = open(path, O_DIRECTORY | O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
    if (directory < 0) {
        fputs("Tenon: TENON_CRASH_DIR requires an existing absolute directory\n", stderr);
        return;
    }
    struct timespec now = {0};
    clock_gettime(CLOCK_REALTIME, &now);
    snprintf(filename, sizeof(filename), "tenon-%ld-%09ld-%ld.tncrash",
             (long)now.tv_sec, now.tv_nsec, (long)getpid());
    crash_prepare_stack();
    crash_index();
    stack_t stack = {.ss_sp = alternate, .ss_size = sizeof(alternate)}, previous;
    if (!sigaltstack(NULL, &previous) && (previous.ss_flags & SS_DISABLE))
        sigaltstack(&stack, NULL);
    struct sigaction action = {.sa_sigaction = record,
                               .sa_flags = SA_RESETHAND | SA_ONSTACK | SA_SIGINFO};
    sigemptyset(&action.sa_mask);
    for (size_t i = 0; i < sizeof(signals) / sizeof(*signals); ++i) {
        struct sigaction prior;
        int id = signals[i].id;
        if (!sigaction(id, NULL, &prior) && prior.sa_handler == SIG_DFL)
            sigaction(id, &action, NULL);
    }
}

__attribute__((destructor)) static void finish(void) {
    if (directory < 0)
        return;
    for (size_t i = 0; i < sizeof(signals) / sizeof(*signals); ++i) {
        struct sigaction current, reset = {.sa_handler = SIG_DFL};
        int id = signals[i].id;
        sigemptyset(&reset.sa_mask);
        if (!sigaction(id, NULL, &current) && (current.sa_flags & SA_SIGINFO) &&
            current.sa_sigaction == record)
            sigaction(id, &reset, NULL);
    }
    stack_t stack, off = {.ss_flags = SS_DISABLE};
    if (!sigaltstack(NULL, &stack) && stack.ss_sp == alternate)
        sigaltstack(&off, NULL);
    close(directory);
}
