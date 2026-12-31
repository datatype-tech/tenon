#ifndef TENON_NGX_MODULE_PATH_H
#define TENON_NGX_MODULE_PATH_H
#include <stdbool.h>
#include <string.h>
#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <wchar.h>

typedef wchar_t NgxModuleFile[32768];

/** Only an explicit drive-absolute override or a sibling of the native executable
 * may provide an adapter. An invalid explicit choice never loads a different DLL.
 * @param path Caller-owned UTF-16 storage.
 * @return True for an existing file, without executing any module code.
 */
static inline bool ngx_module_file(NgxModuleFile path) {
    SetLastError(ERROR_SUCCESS);
    DWORD n = GetEnvironmentVariableW(L"TENON_NGX_MODULE_PATH", path, 32768);
    if (n) {
        if (n < 4 || n >= 32768 || path[1] != L':' || (path[2] != L'\\' && path[2] != L'/'))
            return false;
        if (!((path[0] >= L'A' && path[0] <= L'Z') || (path[0] >= L'a' && path[0] <= L'z')))
            return false;
    } else {
        DWORD code = GetLastError();
        if (code != ERROR_SUCCESS && code != ERROR_ENVVAR_NOT_FOUND)
            return false;
        static const wchar_t name[] = L"tenon_ngx.dll";
        n = GetModuleFileNameW(NULL, path, 32768);
        if (!n || n >= 32768)
            return false;
        wchar_t* slash = wcsrchr(path, L'\\');
        if (!slash || (size_t)(slash - path) + 1 + sizeof(name) / sizeof(*name) > 32768)
            return false;
        memcpy(slash + 1, name, sizeof(name));
    }
    DWORD mode = GetFileAttributesW(path);
    return mode != INVALID_FILE_ATTRIBUTES && !(mode & FILE_ATTRIBUTE_DIRECTORY);
}
#else
#include <stdlib.h>
#include <sys/stat.h>
#include <unistd.h>

typedef char NgxModuleFile[4096];

/** Share an approved adapter between desktop applications, independent of their
 * working directories. Validate the selected file before loading its API.
 * @param path Caller-owned storage for the resolved filename.
 * @return True for a readable regular file. ABI and driver checks occur at startup.
 */
static inline bool ngx_module_file(NgxModuleFile path) {
    const char* file = getenv("TENON_NGX_MODULE_PATH");
    if (file && *file) {
        if (*file != '/' || strlen(file) >= sizeof(NgxModuleFile))
            return false;
        strcpy(path, file);
    } else {
        static const char name[] = "libtenon_ngx.so";
        ssize_t n = readlink("/proc/self/exe", path, sizeof(NgxModuleFile) - 1);
        if (n < 1 || (size_t)n >= sizeof(NgxModuleFile) - 1)
            return false;
        path[n] = 0;
        char* slash = strrchr(path, '/');
        if (!slash || (size_t)(slash - path) + 1 + sizeof(name) > sizeof(NgxModuleFile))
            return false;
        memcpy(slash + 1, name, sizeof(name));
    }
    struct stat st;
    return stat(path, &st) == 0 && S_ISREG(st.st_mode) && !access(path, R_OK);
}
#endif
#endif
