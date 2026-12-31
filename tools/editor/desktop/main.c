/** Static single-file edition. Use one origin across restarts so the browser
 * keeps its IndexedDB project library. The Linux SDK has its own project API. */
#include "host.h"

enum { MAX_CLIENTS = 32 };
static Client clients[MAX_CLIENTS];
static char address[64];

static bool receive_request(Client* c) {
    int left = (int)sizeof(c->request) - c->bytes - 1;
    if (!left)
        return false;
    int received = recv(c->socket, c->request + c->bytes, left, 0);
    if (received < 0)
        return later();
    if (!received || memchr(c->request + c->bytes, 0, received))
        return false;
    c->bytes += received;
    c->request[c->bytes] = 0;
    return !strstr(c->request, "\r\n\r\n") || respond(c, address);
}

static bool send_chunk(Client* c) {
    int offset = c->sent - c->header_size;
    const char* data;
    int count;
    if (offset < 0) {
        data = c->header + c->sent;
        count = -offset;
    } else {
        data = (const char*)tenon_archive + c->slice->offset + c->within;
        count = c->slice->bytes - c->within;
    }
    int n = send(c->socket, data, count > 65536 ? 65536 : count, 0);
    if (n < 0)
        return later();
    if (offset >= 0) {
        c->within += n;
        if (c->within == c->slice->bytes) {
            c->slice++;
            c->within = 0;
        }
    }
    c->sent += n;
    c->deadline = seconds() + 30;
    return n && c->sent < c->header_size + c->size;
}

static int loop(Socket server) {
    for (int i = 0; i < MAX_CLIENTS; i++)
        clients[i].socket = NONE;
    for (;;) {
        fd_set readers, writers;
        FD_ZERO(&readers);
        FD_ZERO(&writers);
        FD_SET(server, &readers);
        Socket top = server;
        int empty = -1;
        for (int i = 0; i < MAX_CLIENTS; i++) {
            Client* c = clients + i;
            if (c->socket == NONE) {
                empty = i;
                continue;
            }
            if (c->socket > top)
                top = c->socket;
            if (c->header_size)
                FD_SET(c->socket, &writers);
            else
                FD_SET(c->socket, &readers);
        }
        struct timeval timeout = {1, 0};
        if (select((int)top + 1, &readers, &writers, NULL, &timeout) < 0) {
            if (later())
                continue;
            return 1;
        }
        for (int i = 0; i < MAX_CLIENTS; i++) {
            Client* c = clients + i;
            if (c->socket == NONE)
                continue;
            if (seconds() >= c->deadline ||
                (FD_ISSET(c->socket, &readers) && !receive_request(c)) ||
                (FD_ISSET(c->socket, &writers) && !send_chunk(c))) {
                close_socket(c->socket);
                c->socket = NONE;
                empty = i;
            }
        }
        if (FD_ISSET(server, &readers)) {
            Socket s = accept(server, NULL, NULL);
            if (s == NONE)
                continue;
            if (empty < 0 || !configure(s)) {
                close_socket(s);
                continue;
            }
            clients[empty] = (Client){.socket = s, .deadline = seconds() + 10};
        }
    }
}

static void browse(const char* url) {
#ifdef _WIN32
    ShellExecuteA(NULL, "open", url, NULL, NULL, SW_SHOWNORMAL);
#else
    if (getenv("DISPLAY") || getenv("WAYLAND_DISPLAY")) {
        signal(SIGCHLD, SIG_IGN);
        if (fork() == 0) {
            execlp("xdg-open", "xdg-open", url, (char*)NULL);
            _exit(1);
        }
    }
#endif
}

static int usage(void) {
    fputs("Usage: TenonEditor [--no-open] [--port 0..65535] [--lang zh|en]\n", stderr);
    return 2;
}

int main(int argc, char** argv) {
    int port = 18791;
    bool open_browser = true;
    const char* query = "";
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "--no-open"))
            open_browser = false;
        else if (!strcmp(argv[i], "--lang") && ++i < argc) {
            if (!strcmp(argv[i], "en"))
                query = "?lang=en";
            else if (!strcmp(argv[i], "zh"))
                query = "?lang=zh";
            else
                return usage();
        } else if (!strcmp(argv[i], "--port") && ++i < argc) {
            char* end;
            long value = strtol(argv[i], &end, 10);
            if (!*argv[i] || *end || value < 0 || value > 65535)
                return usage();
            port = (int)value;
        } else
            return usage();
    }
#ifdef _WIN32
    SetConsoleOutputCP(CP_UTF8);
    SetConsoleTitleA("Tenon Editor");
    WSADATA network;
    if (WSAStartup(MAKEWORD(2, 2), &network))
        return 1;
#else
    signal(SIGPIPE, SIG_IGN);
#endif
    Socket server = socket(AF_INET, SOCK_STREAM, 0);
    if (server == NONE)
        return 1;
    int enable = 1;
#ifdef _WIN32
    int len = sizeof(struct sockaddr_in);
    setsockopt(server, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, (const char*)&enable, sizeof(enable));
#else
    socklen_t len = sizeof(struct sockaddr_in);
    setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &enable, sizeof(enable));
#endif
    struct sockaddr_in local = {0};
    local.sin_family = AF_INET;
    local.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    local.sin_port = htons((uint16_t)port);
    if (!configure(server) || bind(server, (struct sockaddr*)&local, len) || listen(server, 32) ||
        getsockname(server, (struct sockaddr*)&local, &len)) {
        fprintf(
            stderr,
            "Cannot open port %d. Check for another Tenon Editor window or use --port NUMBER.\n",
            port);
        close_socket(server);
        return 1;
    }
    char url[96];
    snprintf(address, sizeof(address), "127.0.0.1:%u", (unsigned)ntohs(local.sin_port));
    snprintf(url, sizeof(url), "http://%s/%s", address, query);
    printf("Tenon Editor  %s\n", url);
    puts(
        "Keep this window open. Press Ctrl+C to stop.\n"
        "Projects stay in this browser profile and port. Export a ZIP before clearing data or switching devices.");
    fflush(stdout);
    if (open_browser)
        browse(url);
    return loop(server);
}
