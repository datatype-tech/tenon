#include "../../rays.h"
#include "../../screen.h"
#include "../scene.h"

extern int cpu_prepare_scene(Frame* f);

int32_t tenon_rays_probes(int64_t id, int32_t spacing, int32_t samples) {
    Frame* f = rt_frame(id);
    if (!f || f->completed || !f->pixel_count || f->scene.bounces || spacing < 4 || spacing > 32 ||
        samples < 4 || samples > 128)
        return 0;
    return cpu_prepare_scene(f) ? 2 : 0;
}

/** Keep the same SDK ABI for both builds. Returning zero leaves the frame
 * untouched so the Bid renderer takes responsibility for the entire pass. */
int32_t tenon_rays_preview(int64_t id) {
    (void)id;
    return 0;
}

int32_t tenon_screen_color(int64_t id) {
    (void)id;
    return 0;
}
