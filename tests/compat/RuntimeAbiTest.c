#if !defined(_WIN32)
#define _POSIX_C_SOURCE 200112L
#endif

#include "tenon_runtime.h"

#include <stdio.h>
#include <string.h>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <dlfcn.h>
#endif

#define CHECK(condition)                                                               \
    do {                                                                               \
        if (!(condition)) {                                                            \
            fprintf(stderr, "check failed at line %d: %s\n", __LINE__, #condition);    \
            return 1;                                                                  \
        }                                                                              \
    } while (0)

static void* loader_symbol(const char* name) {
#if defined(_WIN32)
    HMODULE module = GetModuleHandleA("TRuntime.dll");
    FARPROC found = module ? GetProcAddress(module, name) : NULL;
    void* address = NULL;
    if (found != NULL)
        memcpy(&address, &found, sizeof(address));
    return address;
#else
    return dlsym(RTLD_DEFAULT, name);
#endif
}

/** A lifecycle flag cannot equal the loader's address of an export, cannot
   serve two different exports, and cannot reject a libc name while still
   returning the real TRuntime functions before initialize. */
static int expect_export(const char* name) {
    void* resolved = tenon_runtime_symbol(name);
    void* exported = loader_symbol(name);
    if (resolved == NULL || exported == NULL || resolved != exported) {
        fprintf(stderr, "export mismatch for %s (resolved %p, loader %p)\n", name,
                resolved, exported);
        return 1;
    }
    return 0;
}

int main(void) {
    CHECK(sizeof(void*) == sizeof(void (*)(void)));
    CHECK(tenon_runtime_symbol(NULL) == NULL);
    CHECK(tenon_runtime_symbol("") == NULL);
    CHECK(tenon_runtime_symbol("malloc") == NULL);
    CHECK(tenon_runtime_symbol("dlsym") == NULL);
    CHECK(tenon_runtime_symbol("tns_core_runtime_initialize") == NULL);
    CHECK(tenon_runtime_symbol("tenon_runtime_info_missing") == NULL);

    CHECK(expect_export("tenon_runtime_info") == 0);
    CHECK(expect_export("tenon_runtime_initialize") == 0);
    CHECK(expect_export("tenon_runtime_shutdown") == 0);
    CHECK(expect_export("tenon_runtime_symbol") == 0);

    void* info_address = tenon_runtime_symbol("tenon_runtime_info");
    void* init_address = tenon_runtime_symbol("tenon_runtime_initialize");
    CHECK(info_address != init_address);

    typedef const TenonRuntimeInfo* (*InfoFn)(void);
    InfoFn info = NULL;
    memcpy(&info, &info_address, sizeof(info));
    CHECK(info() == tenon_runtime_info());
    CHECK(info()->abi_version == 1);
    CHECK(info()->runtime_version == 1);
    CHECK(strcmp(info()->name, "TRuntime") == 0);

    CHECK(tenon_runtime_initialize() == 0);
    CHECK(expect_export("tenon_runtime_shutdown") == 0);
    tenon_runtime_shutdown();
    CHECK(expect_export("tenon_runtime_info") == 0);
    CHECK(tenon_runtime_symbol("malloc") == NULL);
    return 0;
}
