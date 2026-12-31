#define _GNU_SOURCE
#include "capture.h"
#include <elf.h>
#include <link.h>
#include <string.h>
#include <unistd.h>

enum { MAX_IMAGES = 192, MAX_ID = 32 };
static const char digits[] = "0123456789abcdef";

typedef struct {
    uintptr_t base, first, last;
    char label[MAX_ID * 2 + 1 + 96];
    size_t length;
} Image;

static Image images[MAX_IMAGES];
static size_t loaded;

/** Accept notes only when the loader actually mapped the entire note range. */
static size_t build_id(char* dst, const struct dl_phdr_info* module) {
    for (unsigned i = 0; i < module->dlpi_phnum; ++i) {
        const ElfW(Phdr)* p = module->dlpi_phdr + i;
        if (p->p_type != PT_NOTE || !p->p_filesz)
            continue;
        bool mapped = false;
        for (unsigned j = 0; j < module->dlpi_phnum; ++j) {
            const ElfW(Phdr)* segment = module->dlpi_phdr + j;
            if (segment->p_type == PT_LOAD && (segment->p_flags & PF_R) &&
                p->p_vaddr >= segment->p_vaddr && p->p_filesz <= segment->p_filesz &&
                p->p_vaddr - segment->p_vaddr <= segment->p_filesz - p->p_filesz)
                mapped = true;
        }
        if (!mapped)
            continue;
        const unsigned char* ptr = (const unsigned char*)(module->dlpi_addr + p->p_vaddr);
        size_t left = p->p_filesz;
        while (left >= sizeof(ElfW(Nhdr))) {
            ElfW(Nhdr) n;
            memcpy(&n, ptr, sizeof(n));
            size_t begin = sizeof(n) + ((n.n_namesz + (size_t)3) & ~(size_t)3);
            size_t size = begin + ((n.n_descsz + (size_t)3) & ~(size_t)3);
            if (size > left)
                break;
            if (n.n_type == NT_GNU_BUILD_ID && n.n_namesz == 4 && n.n_descsz &&
                n.n_descsz <= MAX_ID && !memcmp(ptr + sizeof(n), "GNU", 4)) {
                for (unsigned k = 0; k < n.n_descsz; ++k) {
                    dst[k * 2] = digits[ptr[begin + k] >> 4];
                    dst[k * 2 + 1] = digits[ptr[begin + k] & 15];
                }
                return 2 * n.n_descsz;
            }
            ptr += size;
            left -= size;
        }
    }
    *dst = '-';
    return 1;
}

static int collect(struct dl_phdr_info* module, size_t size, void* data) {
    (void)size;
    (void)data;
    if (loaded == MAX_IMAGES)
        return 1;
    Image* image = images + loaded;
    image->base = module->dlpi_addr;
    image->first = UINTPTR_MAX;
    image->last = 0;
    for (unsigned i = 0; i < module->dlpi_phnum; ++i) {
        const ElfW(Phdr)* p = module->dlpi_phdr + i;
        if (p->p_type != PT_LOAD || !(p->p_flags & PF_X))
            continue;
        uintptr_t start = image->base + p->p_vaddr, end = start + p->p_memsz;
        if (start < image->first)
            image->first = start;
        if (end > image->last)
            image->last = end;
    }
    if (image->first >= image->last)
        return 0;
    size_t n = build_id(image->label, module);
    image->label[n++] = ' ';
    const char* name = module->dlpi_name;
    if (!name || !*name)
        name = "application";
    const char* slash = strrchr(name, '/');
    name = slash ? slash + 1 : name;
    for (unsigned i = 0; i < 95 && name[i]; ++i) {
        char c = name[i];
        bool ascii = (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
        image->label[n++] = ascii || c == '.' || c == '-' || c == '_' ? c : '_';
    }
    image->length = n;
    ++loaded;
    return 0;
}

void crash_index(void) {
    dl_iterate_phdr(collect, NULL);
}

/** Record a link-time virtual address and build ID, never an ASLR base or absolute path. */
void crash_location(int fd, uintptr_t address) {
    for (size_t i = 0; i < loaded; ++i) {
        const Image* image = images + i;
        if (address < image->first || address >= image->last)
            continue;
        char offset[18];
        offset[0] = ' ';
        uintptr_t value = address - image->base;
        for (unsigned j = 16; j; --j, value >>= 4)
            offset[j] = digits[value & 15];
        offset[17] = '\n';
        crash_write(fd, image->label, image->length);
        crash_write(fd, offset, sizeof(offset));
        return;
    }
    static const char missing[] = "- unknown 0000000000000000\n";
    crash_write(fd, missing, sizeof(missing) - 1);
}
