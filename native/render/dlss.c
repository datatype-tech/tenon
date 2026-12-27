#include "../dlss.h"

int32_t tenon_dlss_compiled(void) {
#ifdef TENON_NGX
    return 1;
#else
    return 0;
#endif
}

#ifndef TENON_NGX
int32_t tenon_dlss_evaluate(int64_t id, double seconds, int32_t reset) {
    (void)id;
    (void)seconds;
    (void)reset;
    return 0;
}
#endif
