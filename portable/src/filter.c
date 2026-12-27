#include "reconstruct.h"
#include "render/looks.h"
#include "workers.h"

static uint8_t* copy;
static size_t capacity;

void filter_release(void) {
    free(copy);
    copy = NULL;
    capacity = 0;
}

bool port_filter(void) {
    int style = tenon_port_option(FILTER);
    float gain = tenon_port_option(FILTER_GAIN) * .01f;
    bool fxaa = tenon_port_option(ANTIALIAS) == 1;
    if (!fxaa && (!style || gain <= 0))
        return true;
    size_t n = (size_t)screen.width * screen.height * 4;
    if (n > capacity) {
        uint8_t* fresh = realloc(copy, n);
        if (!fresh)
            return false;
        copy = fresh;
        capacity = n;
    }
    memcpy(copy, screen.pixels, n);
    DisplayPass p = {copy, (uint8_t*)screen.pixels, screen.width, screen.height, 4, fxaa, style,
                     gain};
    port_parallel(p.h, display_row, &p);
    return true;
}
