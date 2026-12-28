#include "client.h"
#include <curl/curl.h>
#include <pthread.h>

static pthread_once_t once = PTHREAD_ONCE_INIT;
static bool ready;
static void initialize(void) {
    ready = curl_global_init(CURL_GLOBAL_DEFAULT) == CURLE_OK;
}

static size_t receive(char* src, size_t length, size_t count, void* context) {
    Client* c = context;
    if (length && count > (NET_RX - c->size) / length)
        return 0;
    size_t n = length * count;
    memcpy(c->reply + c->size, src, n);
    c->size += n;
    return n;
}

int net_transfer(Client* c) {
    pthread_once(&once, initialize);
    if (!ready)
        return NET_ERROR;
    CURL* handle = c->transport;
    if (!handle) {
        handle = c->transport = curl_easy_init();
        if (!handle)
            return NET_ERROR;
    }
    struct curl_slist* headers = curl_slist_append(NULL, "Content-Type: text/plain; charset=utf-8");
    if (!headers)
        return NET_ERROR;
    int result = NET_ERROR;
    if (curl_easy_setopt(handle, CURLOPT_URL, c->url) == CURLE_OK &&
        curl_easy_setopt(handle, CURLOPT_NOSIGNAL, 1L) == CURLE_OK &&
        curl_easy_setopt(handle, CURLOPT_TIMEOUT_MS, (long)c->timeout) == CURLE_OK &&
        curl_easy_setopt(handle, CURLOPT_HTTPHEADER, headers) == CURLE_OK &&
        curl_easy_setopt(handle, CURLOPT_POSTFIELDS, c->body) == CURLE_OK &&
        curl_easy_setopt(handle, CURLOPT_WRITEFUNCTION, receive) == CURLE_OK &&
        curl_easy_setopt(handle, CURLOPT_WRITEDATA, c) == CURLE_OK) {
        CURLcode rc = curl_easy_perform(handle);
        long status = 0;
        if (rc == CURLE_OK &&
            curl_easy_getinfo(handle, CURLINFO_RESPONSE_CODE, &status) == CURLE_OK &&
            status >= 100 && status <= 599)
            result = (int)status;
        else if (rc == CURLE_OPERATION_TIMEDOUT)
            result = NET_TIMEOUT;
        else if (rc == CURLE_WRITE_ERROR)
            result = NET_LENGTH;
    }
    curl_easy_reset(handle);
    curl_slist_free_all(headers);
    return result;
}

void net_release(Client* c) {
    if (c->transport)
        curl_easy_cleanup(c->transport);
}
