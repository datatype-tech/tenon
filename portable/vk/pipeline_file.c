#if !defined(TENON_PORTABLE) || defined(TENON_COMPUTE)
#if !defined(_WIN32) && !defined(_POSIX_C_SOURCE)
#define _POSIX_C_SOURCE 200809L
#endif
#include "pipeline_file.h"
#include <stdlib.h>
#include <string.h>

static bool enabled(const char* name) {
    const char* flag = getenv(name);
    return flag && !strcmp(flag, "1");
}

static bool write_blob(FILE* f, const void* header, size_t prefix, const void* data, size_t n) {
    bool ok = fwrite(header, 1, prefix, f) == prefix && fwrite(data, 1, n, f) == n;
    return fclose(f) == 0 && ok;
}

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <io.h>
#include <fcntl.h>

static bool directory(PipelineFile* dst, const char* key) {
    wchar_t base[4096], folder[4096];
    DWORD n = GetEnvironmentVariableW(L"TENON_VK_CACHE_DIR", base, 4096);
    bool custom = n != 0;
    if (!custom)
        n = GetEnvironmentVariableW(L"LOCALAPPDATA", base, 4096);
    if (n < 3 || n >= 4096 || base[1] != L':' || (base[2] != L'\\' && base[2] != L'/'))
        return false;
    int len = swprintf(folder, 4096, L"%ls%ls", base, custom ? L"" : L"\\TenonVulkan");
    if (len <= 0 || len >= 4096)
        return false;
    if (dst->writable)
        CreateDirectoryW(folder, NULL);
    DWORD flags = GetFileAttributesW(folder);
    if (flags == INVALID_FILE_ATTRIBUTES || (flags & FILE_ATTRIBUTE_REPARSE_POINT) ||
        !(flags & FILE_ATTRIBUTE_DIRECTORY))
        return false;
    len = swprintf(dst->path, 4096, L"%ls\\tenon-%hs.tnpc", folder, key);
    return len > 0 && len < 4096;
}

FILE* pipeline_reader(const PipelineFile* dst) {
    DWORD attrs = GetFileAttributesW(dst->path);
    if (attrs == INVALID_FILE_ATTRIBUTES ||
        (attrs & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)))
        return NULL;
    return _wfopen(dst->path, L"rb");
}

bool pipeline_publish(const PipelineFile* dst, const void* header, size_t prefix,
                      const void* blob, size_t n) {
    wchar_t tmp[4160];
    if (!dst->writable || swprintf(tmp, 4160, L"%ls.%lu.%lu.tmp", dst->path,
                                  GetCurrentProcessId(), GetCurrentThreadId()) < 0)
        return false;
    int fd = _wopen(tmp, _O_WRONLY | _O_CREAT | _O_EXCL | _O_BINARY | _O_NOINHERIT, 0600);
    if (fd < 0)
        return false;
    FILE* f = _fdopen(fd, "wb");
    if (!f)
        _close(fd);
    if (f && write_blob(f, header, prefix, blob, n) &&
        MoveFileExW(tmp, dst->path, MOVEFILE_REPLACE_EXISTING))
        return true;
    DeleteFileW(tmp);
    return false;
}
#else
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

static bool usable(const char* path, bool create) {
    struct stat st;
    if (create)
        mkdir(path, 0700);
    return !lstat(path, &st) && S_ISDIR(st.st_mode) && st.st_uid == geteuid() &&
           !(st.st_mode & 0022);
}

static bool directory(PipelineFile* dst, const char* key) {
    const char* root = getenv("TENON_VK_CACHE_DIR");
    char base[4096], folder[4096];
    if (!root || !*root) {
        const char* xdg = getenv("XDG_CACHE_HOME");
        if (!xdg || *xdg != '/') {
            const char* home = getenv("HOME");
            if (!home || *home != '/' || snprintf(base, sizeof(base), "%s/.cache", home) >= 4096)
                return false;
            xdg = base;
        }
        if (!usable(xdg, dst->writable) ||
            snprintf(folder, sizeof(folder), "%s/tenon-vulkan", xdg) >= 4096)
            return false;
        root = folder;
    }
    if (*root != '/' || !usable(root, dst->writable))
        return false;
    int n = snprintf(dst->path, sizeof(dst->path), "%s/tenon-%s.tnpc", root, key);
    return n > 0 && n < 4096;
}

FILE* pipeline_reader(const PipelineFile* dst) {
    int fd = open(dst->path, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK);
    if (fd < 0)
        return NULL;
    struct stat st;
    FILE* f = NULL;
    if (!fstat(fd, &st) && S_ISREG(st.st_mode) && st.st_uid == geteuid() && !(st.st_mode & 0022))
        f = fdopen(fd, "rb");
    if (!f)
        close(fd);
    return f;
}

/** Readers always see a complete previous or next generation, even with concurrent writers. */
bool pipeline_publish(const PipelineFile* dst, const void* header, size_t prefix,
                      const void* blob, size_t n) {
    char tmp[4128];
    if (!dst->writable ||
        snprintf(tmp, sizeof(tmp), "%s.XXXXXX", dst->path) >= (int)sizeof(tmp))
        return false;
    int fd = mkstemp(tmp);
    if (fd < 0)
        return false;
    FILE* f = fdopen(fd, "wb");
    if (!f)
        close(fd);
    if (f && write_blob(f, header, prefix, blob, n) && !rename(tmp, dst->path))
        return true;
    unlink(tmp);
    return false;
}
#endif

bool pipeline_location(PipelineFile* dst, const char* key) {
    dst->writable = !enabled("TENON_CACHE_READ_ONLY");
    if (!enabled("TENON_NO_CACHE") && directory(dst, key))
        return true;
    dst->path[0] = 0;
    dst->writable = false;
    return false;
}
#endif
