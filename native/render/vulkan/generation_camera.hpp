#ifndef TENON_GENERATION_CAMERA_HPP
#define TENON_GENERATION_CAMERA_HPP
#include "projection.h"
#include "../ngx/camera.hpp"

/** Frame generation expects normalized motion, in contrast to the pixel units used for SR. */
static bool generation_camera(NVSDK_NGX_DLSSG_Opt_Eval_Params& out, const Frame& f, Camera previous,
                              bool reset) {
    const Scene& s = f.scene;
    const Camera& c = s.current;
    Projection camera, prior;
    if (!projection(c, &camera) || !projection(reset ? c : previous, &prior))
        return false;
    fill_camera(out, camera, prior, c.lens.z, c.lens.w, c.origin.w != 0, reset, s.jitter.x,
                s.jitter.y, s.width, s.height, f.resolved_width, f.resolved_height);
    return true;
}
#endif
