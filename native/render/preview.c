#define _POSIX_C_SOURCE 200809L
#include "preview.h"
#include "../render.h"
#include <errno.h>
#include <limits.h>
#include <poll.h>
#include <stdlib.h>
#include <stdio.h>
#include <sys/socket.h>
#include <unistd.h>

/** The local editor dedicates an inherited socket to a single renderer process. Only
 * one immutable command line is accepted, and each request reopens its draft files. */
static int control = -1, adapter, mode;
static Gpu* retained;
static bool reused;

Gpu* preview_acquire(int index, int backend, unsigned dlss, int* status) {
    if (retained && adapter == index && mode == backend && !dlss) {
        Gpu* g = retained;
        retained = NULL;
        reused = true;
        *status = 1;
        return g;
    }
    if (control >= 0) {
        gpu_destroy(retained);
        retained = NULL;
        adapter = index;
        mode = backend;
    }
    return gpu_create(index, backend == 2 || backend == 4, backend >= 3, dlss, status);
}

void preview_release(Gpu* g) {
    if (g && control >= 0 && !retained && gpu_suspend(g))
        retained = g;
    else
        gpu_destroy(g);
}

static bool start(void) {
    const char* value = getenv("TENON_PREVIEW_SOCKET");
    if (!value || !*value)
        return false;
    char* end = NULL;
    long fd = strtol(value, &end, 10);
    int type = 0;
    socklen_t size = sizeof(type);
    if (*end || fd < 3 || fd > INT_MAX ||
        getsockopt((int)fd, SOL_SOCKET, SO_TYPE, &type, &size) || type != SOCK_STREAM)
        return false;
    control = (int)fd;
    return true;
}

static bool next_request(int32_t status) {
    unsigned char message[] = {'T', (unsigned char)status, reused};
    fflush(stdout);
    fflush(stderr);
    if (send(control, message, sizeof(message), MSG_NOSIGNAL) != (ssize_t)sizeof(message) ||
        status != 0 || !retained)
        return false;
    struct pollfd ready = {.fd = control, .events = POLLIN};
    int result;
    do {
        result = poll(&ready, 1, 45000);
    } while (result < 0 && errno == EINTR);
    unsigned char request;
    return result == 1 && (ready.revents & POLLIN) &&
           recv(control, &request, 1, 0) == 1 && request == 'R';
}

int32_t tenon_rt_preview_step(int32_t status) {
    if (status < 0)
        return start();
    if (control < 0)
        return 0;
    if (next_request(status)) {
        reused = false;
        return 1;
    }
    gpu_destroy(retained);
    retained = NULL;
    close(control);
    control = -1;
    return 0;
}
