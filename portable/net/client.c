#include "client.h"

typedef struct {
    int64_t key;
    Client* value;
} Endpoint;
static Endpoint clients[NET_CLIENTS];
static int64_t serial = NET_CLIENTS;

static Client* lookup(int64_t id) {
    Endpoint* entry = id > 0 ? clients + id % NET_CLIENTS : NULL;
    return entry && id == entry->key ? entry->value : NULL;
}

static bool address(const char* url) {
    if (!url || strlen(url) > 1024)
        return false;
    const char* host = !strncmp(url, "https://", 8)  ? url + 8
                       : !strncmp(url, "http://", 7) ? url + 7
                                                     : NULL;
    if (!host || !*host || strchr("/?#:", *host))
        return false;
    for (const char* p = host; *p; p++)
        if (*p <= 32 || *p >= 127 || strchr("@#\\", *p))
            return false;
    return true;
}

int64_t tenon_network_open(const char* url, int32_t ms) {
    if (ms < 100 || ms > 30000 || !address(url) || serial > INT64_MAX - NET_CLIENTS)
        return 0;
    for (int i = 0; i < NET_CLIENTS; i++) {
        if (clients[i].value)
            continue;
        Client* c = calloc(1, sizeof(Client));
        if (!c)
            return 0;
        c->slot = i;
        c->timeout = ms;
        strcpy(c->url, url);
        c->status = 1;
        if (!net_start(c)) {
            free(c);
            return 0;
        }
        clients[i] = (Endpoint){serial + i, c};
        serial += NET_CLIENTS;
        return clients[i].key;
    }
    return 0;
}

int32_t tenon_network_post(int64_t id, const char* text) {
    Client* c = lookup(id);
    if (!c || !c->status || !text || !*text || strlen(text) > NET_TX)
        return 0;
    strcpy(c->body, text);
    c->size = c->cursor = 0;
    c->status = 0;
    net_send(c);
    return 1;
}

int32_t tenon_network_poll(int64_t id) {
    Client* c = lookup(id);
    if (!c)
        return NET_CLOSED;
    if (!c->status)
        net_poll(c);
    return c->status;
}

int32_t tenon_network_next(int64_t id) {
    Client* c = lookup(id);
    if (!c || c->status < 100)
        return -1;
    if (c->cursor >= c->size)
        return 0;
    unsigned lead = c->reply[c->cursor++];
    if (lead > 0 && lead < 0x80)
        return (int32_t)lead;
    if (lead >= 0xc2 && lead <= 0xf4) {
        int n = lead < 0xe0 ? 1 : lead < 0xf0 ? 2 : 3;
        unsigned value = lead & (0x3fU >> n);
        if (c->size - c->cursor >= (size_t)n) {
            for (int i = 0; i < n; i++) {
                unsigned byte = c->reply[c->cursor++];
                if ((byte & 0xc0) != 0x80)
                    goto bad;
                value = (value << 6) | (byte & 0x3f);
            }
            if (value >= (n == 1   ? 0x80u
                          : n == 2 ? 0x800u
                                   : 0x10000u) &&
                value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff))
                return (int32_t)value;
        }
    }
bad:
    c->status = NET_TEXT;
    return -1;
}

void tenon_network_close(int64_t id) {
    Client* c = lookup(id);
    if (c) {
        clients[c->slot] = (Endpoint){0};
        net_stop(c);
    }
}
