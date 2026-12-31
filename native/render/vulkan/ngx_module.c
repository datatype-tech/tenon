#define _POSIX_C_SOURCE 200809L
#include "ngx.h"
#include <SDL3/SDL_filesystem.h>
#include <dlfcn.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include "../ngx/module_path.h"

/** The shared module owns one NGX queue. Keep it bound for the entire device lifetime. */
typedef struct NgxAdapter {
    void* library;
    const LiveApi* api;
    wchar_t* path;
} NgxAdapter;

static atomic_flag busy = ATOMIC_FLAG_INIT;

/** Capability listings must not execute module code. Startup validates the ABI and device. */
bool ngx_module_available(void) {
    NgxModuleFile path;
    return ngx_module_file(path);
}

void ngx_module_unload(Device* d) {
    NgxAdapter* a = d->adapter;
    if (!a)
        return;
    if (a->library)
        dlclose(a->library);
    SDL_free(a->path);
    free(a);
    d->adapter = NULL;
    atomic_flag_clear(&busy);
}

bool ngx_module_acquire(Device* d) {
    NgxModuleFile path;
    if (d->adapter || !ngx_module_file(path))
        return false;
    if (atomic_flag_test_and_set(&busy)) {
        fputs("Tenon NGX: another device owns the optional module\n", stderr);
        return false;
    }
    NgxAdapter* a = d->adapter = calloc(1, sizeof(*a));
    if (!a) {
        atomic_flag_clear(&busy);
        return false;
    }
    a->library = dlopen(path, RTLD_NOW | RTLD_LOCAL);
    QueryLiveApi query = NULL;
    if (a->library) {
        void* symbol = dlsym(a->library, "tenon_ngx_live");
        _Static_assert(sizeof(query) == sizeof(symbol), "Vulkan host requires POSIX dlsym");
        memcpy(&query, &symbol, sizeof(query));
    }
    if (query)
        a->api = query(LIVE_NGX_ABI, sizeof(LiveApi));
    if (live_api_complete(a->api)) {
        char* pref = SDL_GetPrefPath("Tenon", "NGX");
        if (pref) {
            a->path = (wchar_t*)SDL_iconv_string("UTF-32LE", "UTF-8", pref, strlen(pref) + 1);
            SDL_free(pref);
        }
        if (a->path)
            return true;
    }
    fputs("Tenon NGX: cannot initialize the local adapter, check path and ABI\n", stderr);
    ngx_module_unload(d);
    return false;
}

static LiveDevice host(const Device* d, VkPhysicalDevice gpu) {
    return (LiveDevice){.instance = d->instance,
                        .gpu = gpu,
                        .device = d->device,
                        .get_instance = vkGetInstanceProcAddr,
                        .get_device = vkGetDeviceProcAddr,
                        .directory = d->adapter->path,
                        .flags = (d->dlss & NGX_RR ? LIVE_NGX_RR : 0) |
                                 (d->dlss & NGX_FG ? LIVE_NGX_FG : 0)};
}

/** Discovery may return extensions that are already requested by ray tracing or WSI. */
bool ngx_extensions(const Device* d, VkPhysicalDevice gpu, const char** names, uint32_t* count,
                    NgxNames storage) {
    if (!d->adapter || *count > MAX_REQUIRED_EXTENSIONS)
        return false;
    LiveDevice h = host(d, gpu);
    LiveExtensions e = {0};
    if (!ngx_ok(d->adapter->api->extensions(&h, &e), "extension discovery") ||
        e.count > LIVE_NGX_EXTENSIONS)
        return false;
    for (unsigned i = 0; i < e.count; ++i) {
        if (!e.names[i][0] || !memchr(e.names[i], 0, sizeof(e.names[i])))
            return false;
        unsigned j = 0;
        while (j < *count && strcmp(names[j], e.names[i]))
            ++j;
        if (j < *count)
            continue;
        if (*count == MAX_REQUIRED_EXTENSIONS)
            return false;
        memcpy(storage[j], e.names[i], sizeof(storage[j]));
        names[j] = storage[j];
        ++*count;
    }
    return true;
}

bool ngx_open(Gpu* g) {
    if (!g->d.adapter || g->ngx)
        return false;
    Ngx* n = g->ngx = calloc(1, sizeof(*n));
    if (!n)
        return false;
    n->api = g->d.adapter->api;
    LiveDevice h = host(&g->d, g->d.gpu);
    n->initialized = ngx_ok(n->api->connect(&h), "device initialization");
    return n->initialized;
}

void ngx_close(Gpu* g) {
    Ngx* n = g->ngx;
    if (!n)
        return;
    if (n->initialized) {
        ngx_release(g);
        n->api->disconnect();
    }
    free(n);
    g->ngx = NULL;
}
