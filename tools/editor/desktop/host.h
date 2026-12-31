#ifndef TENON_EDITOR_HOST_H
#define TENON_EDITOR_HOST_H
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <windows.h>
#include <shellapi.h>
typedef SOCKET Socket;
#define NONE INVALID_SOCKET
#define close_socket closesocket
#define equal_name _strnicmp
static inline uint64_t seconds(void) {
    return GetTickCount64() / 1000;
}
static inline bool configure(Socket s) {
    u_long mode = 1;
    return !ioctlsocket(s, FIONBIO, &mode);
}
static inline bool later(void) {
    return WSAGetLastError() == WSAEWOULDBLOCK;
}
#else
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <signal.h>
#include <strings.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>
typedef int Socket;
#define NONE (-1)
#define close_socket close
#define equal_name strncasecmp
static inline uint64_t seconds(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint64_t)t.tv_sec;
}
static inline bool configure(Socket s) {
    return s < FD_SETSIZE && fcntl(s, F_SETFD, FD_CLOEXEC) == 0 &&
           fcntl(s, F_SETFL, O_NONBLOCK) == 0;
}
static inline bool later(void) {
    return errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR;
}
#endif

/** A continuous byte range in the shared, read-only resource archive. */
typedef struct {
    unsigned offset;
    int bytes;
} Slice;

extern const unsigned char tenon_archive[];

typedef struct {
    Socket socket;
    uint64_t deadline;
    char request[8192], header[1536];
    int bytes, sent, header_size, size;
    const Slice* slice;
    int within;
} Client;

bool respond(Client* c, const char* address);
#endif
