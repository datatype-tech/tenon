// All responses are compiled into the application. A request can never
// address a user file. Keep the editor and the Wasm game on one origin.
#include "host.h"

typedef struct {
    const char* path;
    const char* mime;
    unsigned offset;
    int bytes;
} Resource;

extern const unsigned char tenon_archive[];
#include "files.h"

static const Resource* find(const char* path) {
    if (!strcmp(path, "/"))
        path = "/index.html";
    else if (!strcmp(path, "/game/"))
        path = "/game/index.html";
    for (size_t i = 0; i < sizeof(files) / sizeof(files[0]); i++)
        if (!strcmp(path, files[i].path))
            return &files[i];
    return NULL;
}

static bool host(char* line, const char* address) {
    bool seen = false;
    while (*line && *line != '\r') {
        char* next = strstr(line, "\r\n");
        if (!next)
            return false;
        *next = 0;
        if (!equal_name(line, "Host:", 5)) {
            const char* value = line + 5;
            while (*value == ' ' || *value == '\t')
                value++;
            if (seen || strcmp(value, address))
                return false;
            seen = true;
        }
        line = next + 2;
    }
    return seen;
}

bool respond(Client* c, const char* address) {
    char* line = c->request;
    bool head = !strncmp(line, "HEAD ", 5);
    if (!head && strncmp(line, "GET ", 4))
        return false;
    char* path = line + (head ? 5 : 4);
    char* end = strstr(path, "\r\n");
    if (!end || *path != '/' || !host(end + 2, address))
        return false;
    *end = 0;
    char* version = strchr(path, ' ');
    if (!version || (strcmp(version, " HTTP/1.1") && strcmp(version, " HTTP/1.0")))
        return false;
    *version = 0;
    path[strcspn(path, "?")] = 0;
    const Resource* entry = find(path);
    const bool game = !strncmp(path, "/game/", 6);
    c->size = entry && !head ? entry->bytes : 0;
    c->content = entry ? (const char*)tenon_archive + entry->offset : NULL;
    c->header_size = snprintf(c->header, sizeof(c->header),
        "HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %d\r\n"
        "Connection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
        "Cross-Origin-Opener-Policy: same-origin\r\nCross-Origin-Embedder-Policy: require-corp\r\n"
        "Cross-Origin-Resource-Policy: same-origin\r\nReferrer-Policy: no-referrer\r\n"
        "Content-Security-Policy: default-src 'none'; script-src 'self'%s; worker-src 'self'; "
        "connect-src 'self'; img-src 'self' blob: data:; font-src 'self' blob: data:; "
        "style-src 'self' 'unsafe-inline'; media-src 'self' blob:; frame-src 'self'; "
        "frame-ancestors %s; base-uri 'none'; object-src 'none'\r\n\r\n",
        entry ? "200 OK" : "404 Not Found", entry ? entry->mime : "text/plain",
        entry ? entry->bytes : 0, game ? " 'wasm-unsafe-eval'" : "", game ? "'self'" : "'none'");
    return c->header_size > 0 && (size_t)c->header_size < sizeof(c->header);
}
