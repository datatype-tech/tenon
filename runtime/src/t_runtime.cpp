#if !defined(_WIN32) && !defined(_GNU_SOURCE)
#define _GNU_SOURCE
#endif

#include "t_deps.h"
#include "tenon_runtime.h"

#include <cstdint>
#include <cstring>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <link.h>
#endif

namespace {
constexpr TenonRuntimeInfo kInfo{1, 1, "TRuntime"};
bool g_initialized = false;

#if !defined(_WIN32)
// dlsym() also searches a module's dependencies, so libc names would resolve.
// The shell owns only the symbols defined in TRuntime's own dynamic table.
uint32_t gnu_symbol_count(const uint32_t* gnu) {
    const uint32_t nbuckets = gnu[0];
    const uint32_t symoffset = gnu[1];
    const uint32_t bloom_size = gnu[2];
    // ELF64 bloom words are 8 bytes. Skip them in bytes from the uint32_t
    // header so the step is not scaled as a 4-byte pointer.
    const auto buckets_addr = reinterpret_cast<uintptr_t>(gnu) + 4 * sizeof(uint32_t) +
                              static_cast<uintptr_t>(bloom_size) * sizeof(uint64_t);
    const auto* buckets = reinterpret_cast<const uint32_t*>(buckets_addr);
    const uint32_t* chain = buckets + nbuckets;

    uint32_t count = symoffset;
    for (uint32_t bucket = 0; bucket < nbuckets; ++bucket) {
        uint32_t index = buckets[bucket];
        if (index == 0 || index < symoffset)
            continue;
        bool ended = false;
        for (uint32_t step = 0; step < 4096; ++step) {
            if ((chain[index - symoffset] & 1u) != 0) {
                ended = true;
                break;
            }
            ++index;
        }
        if (ended && index + 1 > count)
            count = index + 1;
    }
    return count;
}

void* defined_function(link_map* map, const char* name) {
    static_assert(sizeof(void*) == 8, "ELF64 GNU hash");
    const ElfW(Sym)* symtab = nullptr;
    const char* strings = nullptr;
    const uint32_t* gnu = nullptr;
    const uint32_t* sysv = nullptr;
    for (const ElfW(Dyn)* dyn = map->l_ld; dyn->d_tag != DT_NULL; ++dyn) {
        const auto ptr = static_cast<uintptr_t>(dyn->d_un.d_ptr);
        if (dyn->d_tag == DT_SYMTAB)
            symtab = reinterpret_cast<const ElfW(Sym)*>(ptr);
        else if (dyn->d_tag == DT_STRTAB)
            strings = reinterpret_cast<const char*>(ptr);
        else if (dyn->d_tag == DT_GNU_HASH)
            gnu = reinterpret_cast<const uint32_t*>(ptr);
        else if (dyn->d_tag == DT_HASH)
            sysv = reinterpret_cast<const uint32_t*>(ptr);
    }
    if (symtab == nullptr || strings == nullptr || (gnu == nullptr && sysv == nullptr))
        return nullptr;

    // SysV nchain is the dynamic symbol count. GNU hash is the fallback when
    // the linker emits only DT_GNU_HASH, which is the usual Linux default.
    const uint32_t count = sysv != nullptr ? sysv[1] : gnu_symbol_count(gnu);
    for (uint32_t i = 0; i < count; ++i) {
        const ElfW(Sym)& sym = symtab[i];
        if (sym.st_shndx == SHN_UNDEF || ELF64_ST_TYPE(sym.st_info) != STT_FUNC)
            continue;
        if (std::strcmp(strings + sym.st_name, name) != 0)
            continue;
        const auto base = static_cast<uintptr_t>(map->l_addr);
        const auto offset = static_cast<uintptr_t>(sym.st_value);
        return reinterpret_cast<void*>(base + offset);
    }
    return nullptr;
}
#endif
} // namespace

extern "C" const TenonRuntimeInfo* tenon_runtime_info(void) {
    return &kInfo;
}

extern "C" int tenon_runtime_initialize(void) {
    if (tns_core_runtime_initialize() != 0)
        return 1;
    if (tdeps_initialize() != 0) {
        tns_core_runtime_shutdown();
        return 1;
    }
    g_initialized = true;
    return 0;
}

extern "C" void tenon_runtime_shutdown(void) {
    g_initialized = false;
    tdeps_shutdown();
    tns_core_runtime_shutdown();
}

extern "C" void* tenon_runtime_symbol(const char* name) {
    if (name == nullptr || name[0] == '\0')
        return nullptr;

#if defined(_WIN32)
    auto marker = &tenon_runtime_info;
    void* self = nullptr;
    static_assert(sizeof(marker) == sizeof(self), "function pointer width");
    std::memcpy(&self, &marker, sizeof(self));
    HMODULE module = nullptr;
    if (!GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS |
                                GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                            static_cast<LPCSTR>(self), &module))
        return nullptr;
    FARPROC found = GetProcAddress(module, name);
    if (found == nullptr)
        return nullptr;
    void* address = nullptr;
    static_assert(sizeof(found) == sizeof(address), "function pointer width");
    std::memcpy(&address, &found, sizeof(address));
    return address;
#else
    auto marker = &tenon_runtime_info;
    void* self = nullptr;
    static_assert(sizeof(marker) == sizeof(self), "function pointer width");
    std::memcpy(&self, &marker, sizeof(self));
    Dl_info info{};
    void* extra = nullptr;
    if (dladdr1(self, &info, &extra, RTLD_DL_LINKMAP) == 0 || extra == nullptr)
        return nullptr;
    return defined_function(static_cast<link_map*>(extra), name);
#endif
}
