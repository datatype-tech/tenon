#include "client.h"
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winhttp.h>
#include <wchar.h>

typedef struct {
    HINTERNET session, connection;
    wchar_t path[1026];
    DWORD flags;
} Http;

void net_release(Client* c) {
    Http* http = c->transport;
    if (http) {
        if (http->connection)
            WinHttpCloseHandle(http->connection);
        if (http->session)
            WinHttpCloseHandle(http->session);
        free(http);
        c->transport = NULL;
    }
}

static Http* connect_http(Client* c) {
    Http* http = c->transport;
    if (http)
        return http;
    wchar_t address[1025] = {0}, host[260] = {0};
    URL_COMPONENTS url = {0};
    url.dwStructSize = sizeof url;
    url.lpszHostName = host;
    url.dwHostNameLength = 260;
    url.dwUrlPathLength = (DWORD)-1;
    url.dwExtraInfoLength = (DWORD)-1;
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, c->url, -1, address, 1025) ||
        !WinHttpCrackUrl(address, 0, 0, &url) || url.dwUrlPathLength + url.dwExtraInfoLength > 1024)
        return NULL;
    http = c->transport = calloc(1, sizeof(Http));
    if (!http)
        return NULL;
    if (url.dwUrlPathLength)
        wmemcpy(http->path, url.lpszUrlPath, url.dwUrlPathLength);
    else
        http->path[0] = L'/';
    if (url.dwExtraInfoLength)
        wmemcpy(http->path + wcslen(http->path), url.lpszExtraInfo, url.dwExtraInfoLength);
    http->flags = url.nScheme == INTERNET_SCHEME_HTTPS ? WINHTTP_FLAG_SECURE : 0;
    http->session = WinHttpOpen(L"Tenon", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME,
                                WINHTTP_NO_PROXY_BYPASS, 0);
    int t = c->timeout;
    if (http->session && WinHttpSetTimeouts(http->session, t, t, t, t))
        http->connection = WinHttpConnect(http->session, host, url.nPort, 0);
    if (!http->connection) {
        net_release(c);
        return NULL;
    }
    return http;
}

static int transfer(Client* c, HINTERNET request) {
    DWORD status = 0, size = sizeof(status), length = (DWORD)strlen(c->body);
    DWORD disabled =
        WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_AUTHENTICATION;
    ULONGLONG start = GetTickCount64();
    if (!WinHttpSetOption(request, WINHTTP_OPTION_DISABLE_FEATURE, &disabled, sizeof disabled) ||
        !WinHttpSendRequest(request, L"Content-Type: text/plain; charset=utf-8\r\n", (DWORD)-1,
                            c->body, length, length, 0) ||
        !WinHttpReceiveResponse(request, NULL) ||
        !WinHttpQueryHeaders(request, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                             WINHTTP_HEADER_NAME_BY_INDEX, &status, &size, WINHTTP_NO_HEADER_INDEX))
        return GetLastError() == ERROR_WINHTTP_TIMEOUT ? NET_TIMEOUT : NET_ERROR;
    while (c->size <= NET_RX) {
        if (GetTickCount64() - start > (ULONGLONG)c->timeout)
            return NET_TIMEOUT;
        DWORD n = 0;
        if (!WinHttpReadData(request, c->reply + c->size, (DWORD)(sizeof c->reply - c->size), &n))
            return GetLastError() == ERROR_WINHTTP_TIMEOUT ? NET_TIMEOUT : NET_ERROR;
        if (!n)
            return status >= 100 && status <= 599 ? (int)status : NET_ERROR;
        c->size += n;
    }
    return NET_LENGTH;
}

int net_transfer(Client* c) {
    Http* http = connect_http(c);
    if (!http)
        return NET_ERROR;
    HINTERNET request =
        WinHttpOpenRequest(http->connection, L"POST", http->path, NULL, WINHTTP_NO_REFERER,
                           WINHTTP_DEFAULT_ACCEPT_TYPES, http->flags);
    if (!request)
        return NET_ERROR;
    int result = transfer(c, request);
    WinHttpCloseHandle(request);
    return result;
}
