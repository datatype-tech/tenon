#ifdef TENON_COMPUTE
#include "live.h"
#include "../../native/render/ngx/module_path.h"

Live live;

bool live_present(void) {
    NgxModuleFile path;
    return ngx_module_file(path);
}

#ifdef _WIN32
static QueryLiveApi open_library(wchar_t* directory) {
    NgxModuleFile path;
    if (!ngx_module_file(path))
        return NULL;
    live.library =
        LoadLibraryExW(path, NULL, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!live.library)
        return NULL;
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", directory, 4096);
    if (n < 3 || n >= 4080 || directory[1] != L':')
        return NULL;
    wcscat(directory, L"\\TenonNGX");
    if (!CreateDirectoryW(directory, NULL) && GetLastError() != ERROR_ALREADY_EXISTS)
        return NULL;
    FARPROC symbol = GetProcAddress(live.library, "tenon_ngx_live");
    QueryLiveApi query;
    _Static_assert(sizeof(query) == sizeof(symbol), "Windows NGX ABI");
    memcpy(&query, &symbol, sizeof(query));
    return query;
}
#else
#include <dlfcn.h>
#include <errno.h>
#include <iconv.h>
#include <sys/stat.h>
#include <unistd.h>

static QueryLiveApi open_library(wchar_t* directory) {
    NgxModuleFile path;
    if (!ngx_module_file(path))
        return NULL;
    live.library = dlopen(path, RTLD_NOW | RTLD_LOCAL);
    if (!live.library)
        return NULL;
    const char* home = getenv("HOME");
    if (!home || *home != '/')
        return NULL;
    int bytes = snprintf(path, 4096, "%s/.tenon-ngx", home);
    if (bytes < 0 || (size_t)bytes >= 4096 || (mkdir(path, 0700) && errno != EEXIST))
        return NULL;
    iconv_t convert = iconv_open("WCHAR_T", "UTF-8");
    if (convert == (iconv_t)-1)
        return NULL;
    char* in = path;
    char* out = (char*)directory;
    size_t input = (size_t)bytes + 1, output = 4096 * sizeof(wchar_t);
    size_t result = iconv(convert, &in, &input, &out, &output);
    iconv_close(convert);
    return result == (size_t)-1 ? NULL : (QueryLiveApi)dlsym(live.library, "tenon_ngx_live");
}
#endif

bool live_check(uint32_t code, const char* operation) {
    if (code)
        fprintf(stderr, "Tenon NGX: %s failed (0x%08x)\n", operation, code);
    return !code;
}

/** Explicit module paths use the same resolver as the full desktop renderer. */
bool live_load(PFN_vkGetInstanceProcAddr lookup) {
    static wchar_t directory[4096];
    QueryLiveApi query = open_library(directory);
    live.api = query ? query(LIVE_NGX_ABI, sizeof(LiveApi)) : NULL;
    if (!live_api_complete(live.api)) {
        fputs("Tenon: missing or incompatible Tenon NGX module\n", stderr);
        return false;
    }
    live.host = (LiveDevice){.get_instance = lookup,
                             .directory = directory,
                             .flags = (neural.rr ? LIVE_NGX_RR : 0) |
                                      (neural.generation ? LIVE_NGX_FG : 0)};
    return true;
}

/** Query a candidate without changing the previously selected device or its names. */
bool live_query(VkPhysicalDevice gpu, LiveExtensions* out) {
    LiveDevice host = live.host;
    host.instance = vk.instance;
    host.gpu = gpu;
    host.get_device = vk.GetDeviceProcAddr;
    out->count = 0;
    if (!live_check(live.api->extensions(&host, out), "Vulkan extensions") ||
        out->count > LIVE_NGX_EXTENSIONS)
        return false;
    for (uint32_t i = 0; i < out->count; ++i)
        if (!out->names[i][0] || !memchr(out->names[i], 0, sizeof(out->names[i])))
            return false;
    return true;
}

bool live_extensions(uint32_t* count, const char** names) {
    live.host.instance = vk.instance;
    live.host.gpu = vk.gpu;
    LiveExtensions* e = &live.extensions;
    if (!vk.gpu && !live_query(VK_NULL_HANDLE, e))
        return false;
    for (unsigned i = 0; i < e->count; ++i) {
        unsigned j = 0;
        while (j < *count && strcmp(names[j], e->names[i]))
            ++j;
        if (j == *count)
            names[(*count)++] = e->names[i];
    }
    return true;
}

bool live_start(void) {
    live.host.device = vk.device;
    live.host.get_device = vk.GetDeviceProcAddr;
    live.connected = live_check(live.api->connect(&live.host), "device initialization");
    if (live.connected && neural.generation) {
        neural.frame_limit = live.api->generation_limit();
        if (neural.frame_limit < 2 || neural.frame_limit > 6 ||
            neural.generation > (int)neural.frame_limit) {
            fprintf(stderr, "Tenon NGX: requested %dx, maximum supported %ux\n", neural.generation,
                    neural.frame_limit);
            return false;
        }
        printf("Tenon | Vulkan NGX generation=%d maximum=%u target=%u\n", neural.generation,
               neural.frame_limit, neural.frame_target);
    }
    if (live.connected && (!live_programs() || !live_resize())) {
        fputs("Tenon NGX: cannot allocate or create the reconstruction pipeline\n", stderr);
        return false;
    }
    return live.connected;
}

void live_stop(void) {
    if (live.connected) {
        live_reset();
        live.api->disconnect();
    }
    if (live.trace)
        vk.DestroyPipeline(vk.device, live.trace, NULL);
    if (live.resolve)
        vk.DestroyPipeline(vk.device, live.resolve, NULL);
    if (live.pool)
        vk.DestroyDescriptorPool(vk.device, live.pool, NULL);
    if (live.layout)
        vk.DestroyPipelineLayout(vk.device, live.layout, NULL);
    if (live.images)
        vk.DestroyDescriptorSetLayout(vk.device, live.images, NULL);
    storage_release(&live.status);
    if (live.library) {
#ifdef _WIN32
        FreeLibrary(live.library);
#else
        dlclose(live.library);
#endif
    }
    live = (Live){0};
}
#endif
