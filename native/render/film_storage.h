#ifndef TENON_FILM_STORAGE_H
#define TENON_FILM_STORAGE_H
#include "scene.h"
#include <stdlib.h>

/** Dynamic input keeps the high-water mark for the host film and the stable output surface.
 * History and auxiliary allocations are valid only for the exact input extent. */
static inline bool film_storage(Frame* f, size_t count, bool rotate, bool device) {
    if (count != f->pixel_count || device != !f->pixels) {
        if (device) {
            free(f->pixels);
            f->pixels = NULL;
            f->pixel_capacity = 0;
        } else if (!f->pixels || !f->adaptive_input || count > f->pixel_capacity) {
            Pixel* next = malloc(count * sizeof(*next));
            if (!next)
                return false;
            free(f->pixels);
            f->pixels = next;
            f->pixel_capacity = count;
        }
        if (!f->adaptive_input) {
            free(f->display);
            f->display = NULL;
        }
        free(f->history_pixels);
        free(f->cpu_filter);
        free(f->variance);
        f->variance = NULL;
        f->history_pixels = NULL;
        f->cpu_filter = NULL;
        f->pixel_count = count;
    } else if (rotate && !device) {
        Pixel* next = f->history_pixels;
        if (!next)
            next = malloc(count * sizeof(*next));
        if (!next)
            return false;
        f->history_pixels = f->pixels;
        f->pixels = next;
        f->pixel_capacity = count;
    }
    return true;
}
#endif
