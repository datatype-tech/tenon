#ifndef TENON_CLIENT_H
#define TENON_CLIENT_H
#include "network.h"
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#ifdef __wasm__
typedef int Reply;
#else
#include <stdatomic.h>
typedef atomic_int Reply;
#endif

enum { NET_CLIENTS = 8, NET_TX = 8192, NET_RX = 32768 };
enum { NET_ERROR = -1, NET_TIMEOUT = -2, NET_LENGTH = -3, NET_TEXT = -4, NET_CLOSED = -5 };

typedef struct Client {
    int slot, timeout;
    char url[1025], body[NET_TX + 1];
    unsigned char reply[NET_RX + 1];
    size_t size, cursor;
    Reply status;
    void* worker;
    void* transport;
} Client;

bool net_start(Client* c);
void net_send(Client* c);
void net_stop(Client* c);
void net_poll(Client* c);
int net_transfer(Client* c);
void net_release(Client* c);
#endif
