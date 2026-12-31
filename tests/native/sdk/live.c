#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#define VK_NO_PROTOTYPES
#include "render/ngx/live.h"
#include <stdio.h>
#include <string.h>

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#else
#include <dlfcn.h>
#include <stdlib.h>
#include <unistd.h>
#endif

/** Reject relative search paths, then exercise the same real entry with an absolute directory. */
static int path_checks(const LiveApi* api, LiveDevice* host, LiveExtensions* extensions) {
#ifdef _WIN32
    wchar_t path[4096];
    DWORD n = GetModuleFileNameW(NULL, path, 4096);
    if (!n || n >= 4096 || !SetEnvironmentVariableW(L"TENON_NGX_RUNTIME_DIR", path) ||
        api->extensions(host, extensions) != 1 ||
        !SetEnvironmentVariableW(L"TENON_NGX_RUNTIME_DIR", L"C:\\No-TenonNGX-42a33e1\\Missing") ||
        api->extensions(host, extensions) != 1)
        return 8;
    n = GetCurrentDirectoryW(4096, path);
    if (!n || n >= 4096 || !SetEnvironmentVariableW(L"TENON_NGX_RUNTIME_DIR", L".") ||
        api->extensions(host, extensions) != 1 ||
        !SetEnvironmentVariableW(L"TENON_NGX_RUNTIME_DIR", path))
        return 8;
#else
    char path[4096];
    if (setenv("TENON_NGX_RUNTIME_DIR", "/proc/self/exe", 1) ||
        api->extensions(host, extensions) != 1 ||
        setenv("TENON_NGX_RUNTIME_DIR", "/proc/self/exe/missing", 1) ||
        api->extensions(host, extensions) != 1)
        return 8;
    if (!getcwd(path, sizeof path) || setenv("TENON_NGX_RUNTIME_DIR", ".", 1) ||
        api->extensions(host, extensions) != 1 || setenv("TENON_NGX_RUNTIME_DIR", path, 1))
        return 8;
#endif
    uint32_t code = api->extensions(host, extensions);
#ifdef _WIN32
    SetEnvironmentVariableW(L"TENON_NGX_RUNTIME_DIR", NULL);
#else
    unsetenv("TENON_NGX_RUNTIME_DIR");
#endif
    printf("NGX discovery with explicit path code=0x%08x\n", code);
    return code && (code & 0xfff00000u) != 0xbad00000u ? 9 : 0;
}

/** Exercise the actual SDK discovery entry without creating a GPU or a window. */
static int exercise(QueryLiveApi query) {
    if (!query || query(0, sizeof(LiveApi)) || query(LIVE_NGX_ABI, sizeof(LiveApi) - 1))
        return 1;
    const LiveApi* api = query(LIVE_NGX_ABI, sizeof(LiveApi));
    if (!api)
        return 2;
    LiveDevice host = {.directory = L"."};
    LiveExtensions exts = {0};
    LiveSettings cfg = {.preset = 1, .output_width = 1920, .output_height = 1080};
    DlssRange limits;
    LiveFrame frame = {0};
    if (!api->extensions(NULL, &exts) || !api->extensions(&host, NULL) || !api->connect(&host) ||
        !api->range(&cfg, &limits) || !api->create(&cfg, VK_NULL_HANDLE) ||
        !api->evaluate(&frame) || !api->generate || !api->generate(&frame, NULL) ||
        !api->generation_limit || api->generation_limit())
        return 3;
    int check = path_checks(api, &host, &exts);
    if (check)
        return check;
    for (unsigned feature = 0; feature <= (LIVE_NGX_RR | LIVE_NGX_FG); ++feature) {
        host.flags = feature;
        uint32_t code = api->extensions(&host, &exts);
        printf("NGX discovery %s%s code=0x%08x extensions=%u\n",
               feature & LIVE_NGX_RR ? "RR" : "SR", feature & LIVE_NGX_FG ? "+FG" : "", code,
               exts.count);
        if (code && (code & 0xfff00000u) != 0xbad00000u)
            return 4;
        if (exts.count > LIVE_NGX_EXTENSIONS)
            return 5;
        for (uint32_t i = 0; i < exts.count; ++i)
            if (strncmp(exts.names[i], "VK_", 3) ||
                !memchr(exts.names[i], 0, sizeof(exts.names[i])))
                return 6;
        api->release();
        api->disconnect();
        api->disconnect();
    }
    return 0;
}

int main(int argc, char** argv) {
    if (argc != 2)
        return 7;
#ifdef _WIN32
    /** Decode the actual UTF-16 command line so an adapter outside the active code page works. */
    (void)argv;
    int count = 0;
    wchar_t** args = CommandLineToArgvW(GetCommandLineW(), &count);
    if (!args || count != 2) {
        LocalFree(args);
        return 7;
    }
    HMODULE module = LoadLibraryW(args[1]);
    LocalFree(args);
    FARPROC symbol = module ? GetProcAddress(module, "tenon_ngx_live") : NULL;
    QueryLiveApi query;
    _Static_assert(sizeof(query) == sizeof(symbol), "Windows function address size");
    memcpy(&query, &symbol, sizeof(query));
#else
    void* module = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
    QueryLiveApi query = module ? (QueryLiveApi)dlsym(module, "tenon_ngx_live") : NULL;
#endif
    int result = exercise(query);
    if (module) {
#ifdef _WIN32
        FreeLibrary(module);
#else
        dlclose(module);
#endif
    }
    return result;
}
