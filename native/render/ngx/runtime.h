#ifndef TENON_NGX_RUNTIME_H
#define TENON_NGX_RUNTIME_H
#include <nvsdk_ngx_defs.h>
#include <stdbool.h>
#include <string.h>
#include <wchar.h>
#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <iconv.h>
#include <stdlib.h>
#include <sys/stat.h>
#endif

/** An optional feature search directory. Keep separate from the writable NGX application data. */
typedef struct {
    NVSDK_NGX_FeatureCommonInfo info;
    const wchar_t* entry;
    wchar_t path[4096];
} NgxRuntime;

/** Use an explicit absolute directory for both discovery and device initialization.
 * @param runtime Caller-owned storage for the path list and the encoded name.
 * @return False for invalid, truncated or inaccessible explicit directories.
 */
static inline bool ngx_runtime(NgxRuntime* runtime) {
    memset(&runtime->info, 0, sizeof runtime->info);
#if defined(_WIN32)
    SetLastError(ERROR_SUCCESS);
    DWORD n = GetEnvironmentVariableW(L"TENON_NGX_RUNTIME_DIR", runtime->path, 4096);
    if (!n)
        return GetLastError() == ERROR_ENVVAR_NOT_FOUND || GetLastError() == ERROR_SUCCESS;
    const wchar_t* text = runtime->path;
    if (n < 3 || n >= 4096 || text[1] != L':' || (text[2] != L'\\' && text[2] != L'/'))
        return false;
    DWORD mode = GetFileAttributesW(text);
    if (mode == INVALID_FILE_ATTRIBUTES || !(mode & FILE_ATTRIBUTE_DIRECTORY))
        return false;
#else
    char* name = getenv("TENON_NGX_RUNTIME_DIR");
    if (!name || !*name)
        return true;
    struct stat st;
    if (*name != '/' || stat(name, &st) || !S_ISDIR(st.st_mode))
        return false;
    char* dest = (char*)runtime->path;
    size_t source = strlen(name) + 1, available = sizeof runtime->path;
    iconv_t codec = iconv_open("WCHAR_T", "UTF-8");
    if (codec == (iconv_t)-1)
        return false;
    bool ok = iconv(codec, &name, &source, &dest, &available) != (size_t)-1 && source == 0;
    iconv_close(codec);
    if (!ok)
        return false;
#endif
    runtime->entry = runtime->path;
    runtime->info.PathListInfo.Path = &runtime->entry;
    runtime->info.PathListInfo.Length = 1;
    return true;
}

/** Preserve the SDK's normal application-directory search when no path was supplied. */
static inline const NVSDK_NGX_FeatureCommonInfo* ngx_search(const NgxRuntime* runtime) {
    return runtime->info.PathListInfo.Length ? &runtime->info : NULL;
}
#endif
