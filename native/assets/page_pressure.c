#include "page_pressure.h"
#include "../pages.h"

#ifdef TENON_PORTABLE
TvPressure port_pressure;
static TvPressure* readings(int64_t frame) {
    return frame == 1 ? &port_pressure : 0;
}
#else
#include "../render/scene.h"
static TvPressure* readings(int64_t frame) {
    Frame* f = rt_frame(frame);
    return f ? &f->pressure : 0;
}
#endif

int32_t tenon_pages_capacity(int64_t frame, int32_t target) {
    TvPressure* p = readings(frame);
    if (!p || target < 0 || target > 16777216)
        return -1;
    return (int32_t)tv_admit(p, (uint32_t)target);
}

int64_t tenon_pages_memory(int64_t frame, int32_t key) {
    const TvPressure* p = readings(frame);
    if (!p)
        return -1;
    const uint64_t data[] = {p->binding, p->fixed,   p->reclaimable, p->budget,
                             p->usage,   p->samples, p->ordinary};
    return (uint32_t)key < sizeof(data) / sizeof(*data) ? (int64_t)data[key] : -1;
}
