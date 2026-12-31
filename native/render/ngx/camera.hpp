#ifndef TENON_NGX_CAMERA_HPP
#define TENON_NGX_CAMERA_HPP
#include "matrices.h"
#include <float.h>
#include <math.h>
#include <string.h>
#include <nvsdk_ngx_helpers_dlssg_vk.h>

/** Generate bidirectional transforms for a pair of unjittered camera samples.
 * @param inputWidth Width of the active guide rectangle in pixels.
 * @param inputHeight Height of the active guide rectangle in pixels.
 */
static inline void fill_camera(NVSDK_NGX_DLSSG_Opt_Eval_Params& out, const Projection& camera,
                               const Projection& prior, float nearDepth, float farDepth, bool ortho,
                               bool reset, float jitterX, float jitterY, unsigned inputWidth,
                               unsigned inputHeight, unsigned outputWidth, unsigned outputHeight) {
    Matrix backward = reproject(&camera, &prior);
    Matrix forward = reproject(&prior, &camera);
    memcpy(out.cameraViewToClip, camera.clip.m, sizeof(camera.clip.m));
    memcpy(out.clipToCameraView, camera.inverse_clip.m, sizeof(camera.inverse_clip.m));
    memcpy(out.clipToPrevClip, backward.m, sizeof(backward.m));
    memcpy(out.prevClipToClip, forward.m, sizeof(forward.m));
    for (int i = 0; i < 4; ++i)
        out.clipToLensClip[i][i] = 1;
    for (int i = 0; i < 3; ++i) {
        out.cameraRight[i] = camera.inverse_view.m[i];
        out.cameraUp[i] = camera.inverse_view.m[i + 4];
        out.cameraFwd[i] = camera.inverse_view.m[i + 8];
        out.cameraPos[i] = camera.inverse_view.m[i + 12];
    }
    out.cameraNear = nearDepth;
    out.cameraFar = farDepth;
    out.cameraFOV = (float)(2.0 * atan((double)camera.half_height));
    out.cameraAspectRatio = camera.half_width / camera.half_height;
    out.orthoProjection = ortho;
    out.cameraMotionIncluded = true;
    out.reset = reset;
    out.motionVectorsInvalidValue = -FLT_MAX;
    out.jitterOffset[0] = jitterX;
    out.jitterOffset[1] = jitterY;
    out.mvecScale[0] = 1.0f / inputWidth;
    out.mvecScale[1] = 1.0f / inputHeight;
    out.mvecsSubrectSize = out.depthSubrectSize = {inputWidth, inputHeight};
    out.backbufferSubrectSize = out.outputInterpSubrectSize = {outputWidth, outputHeight};
    out.hudLessSubrectSize = out.backbufferSubrectSize;
}
#endif
