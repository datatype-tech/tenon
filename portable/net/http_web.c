#include "client.h"
#define HOST(name) __attribute__((import_module("tenon"), import_name(#name)))
HOST(netStart) extern void start(int slot, const char* url, const char* payload, int timeout);
HOST(netPoll) extern int poll_request(int slot, void* reply, int capacity);
HOST(netAbort) extern void cancel(int slot);

bool net_start(Client* c) {
    (void)c;
    return true;
}
void net_send(Client* c) {
    start(c->slot, c->url, c->body, c->timeout);
}
void net_poll(Client* c) {
    int result = poll_request(c->slot, c->reply, NET_RX);
    if (result > 0) {
        c->size = result % 65536;
        c->status = result / 65536;
    } else {
        c->status = result;
    }
}
void net_stop(Client* c) {
    cancel(c->slot);
    free(c);
}
