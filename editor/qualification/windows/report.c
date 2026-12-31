#include "check.h"
#include "release.h"

/** Only the adapter name originates in the driver log. Keep both the JSON
 * and embedded application/json script valid without interpreting markup. */
static void sanitize(char* out, const char* name) {
    while (*name) {
        unsigned char ch = (unsigned char)*name++;
        *out++ = ch < 32 || ch > 126 || ch == '<' || ch == '"' || ch == '\\' ? '?' : (char)ch;
    }
    *out = 0;
}

static bool report(const char* record) {
    char* html = text(L"..\\Matrix.html", 1024 * 1024);
    if (!html)
        return false;
    const char* start = strstr(html, "<script id=\"records\" type=\"application/json\">[]");
    const char* block = start ? strstr(start, "[]") : NULL;
    FILE* f = block ? _wfopen(L"Report.html", L"wb") : NULL;
    bool ok = f && fprintf(f, "%.*s[%s]%s", (int)(block - html), html, record, block + 2) > 0;
    if (f)
        ok = fclose(f) == 0 && ok;
    free(html);
    return ok;
}

bool write_results(const Evidence* e, const char* client, const SYSTEMTIME* time) {
    const char* tag = e->wine ? "emulated" : "windows";
    char adapter[320], tests[2304], result[8192];
    sanitize(adapter, e->adapter);
    int n;
    if (e->cpu) {
        const char* status = e->blocked ? "blocked" : e->computed ? "pass" : "fail";
        const char* name = e->computed  ? adapter
                           : e->blocked ? "Vulkan compute unavailable"
                                        : "Expected four Vulkan compute frames. See gpu.log";
        n = snprintf(tests, sizeof(tests),
                     "{\"id\":\"%s\",\"status\":\"pass\",\"detail\":\"%s\","
                     "\"metrics\":{\"recording\":\"%s\",\"image\":\"%s\",\"frames\":4,"
                     "\"offlineAudioFrames\":%d}},"
                     "{\"id\":\"%s-gpu\",\"status\":\"%s\",\"detail\":\"%s\","
                     "\"metrics\":{\"frames\":%d,\"sha256\":\"%s\",\"deviceType\":%d,"
                     "\"computeVerified\":%s}}",
                     tag, e->detail, e->tape, e->image, e->audio, tag, status, name, e->frames,
                     e->gpu, e->type, e->computed ? "true" : "false");
    } else {
        n = snprintf(tests, sizeof(tests),
                     "{\"id\":\"%s\",\"status\":\"fail\",\"detail\":\"%s\",\"metrics\":{}}", tag,
                     e->detail);
    }
    if (n < 0 || (size_t)n >= sizeof(tests))
        return false;
    n = snprintf(result, sizeof(result),
                 "{\"schema\":\"tenon.hardware/1\",\"build\":%s,"
                 "\"time\":\"%04u-%02u-%02uT%02u:%02u:%02uZ\","
                 "\"clientProfile\":\"" CHECK_PROFILE "\","
                 "\"system\":\"%s\",\"sha256\":{\"client\":\"%s\"},\"tests\":[%s]}\n",
                 TENON_BUILD, time->wYear, time->wMonth, time->wDay, time->wHour, time->wMinute,
                 time->wSecond, e->wine ? "Wine / Windows x64" : "Windows x64", client, tests);
    if (n < 0 || (size_t)n >= sizeof(result))
        return false;
    FILE* f = _wfopen(L"record.json", L"wb");
    if (!f)
        return false;
    bool ok = fwrite(result, 1, (size_t)n, f) == (size_t)n;
    return fclose(f) == 0 && ok && report(result);
}
