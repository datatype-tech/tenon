#include "render/RenderFrameData.h"

#include <algorithm>
#include <cmath>

#include "render/RenderGeometryState.h"
#include "render/RenderObjects.h"

namespace tenon::render {
namespace {

bool finiteScalar(float value)
{
    return std::isfinite(value);
}

bool validEnvironment(Vec3 value)
{
    return finite(value) && value.x >= 0.0f && value.y >= 0.0f &&
           value.z >= 0.0f;
}

bool validAovFlags(uint32_t flags)
{
    constexpr uint32_t kAll =
        TENON_RENDER_AOV_LINEAR_DEPTH | TENON_RENDER_AOV_MOTION_VECTORS |
        TENON_RENDER_AOV_NORMALS | TENON_RENDER_AOV_ALBEDO |
        TENON_RENDER_AOV_ROUGHNESS | TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE;
    return (flags & ~kAll) == 0;
}

} // namespace

bool prepareFrame(const TenonRenderFrameDesc& desc,
                  const TenonRenderImageDesc& image, FrameData& frame,
                  std::string& error)
{
    if (desc.struct_size != sizeof(TenonRenderFrameDesc) ||
        desc.geometry == nullptr || desc.camera == nullptr ||
        image.struct_size != sizeof(TenonRenderImageDesc) ||
        image.extent.width == 0 || image.extent.height == 0 ||
        image.samples_per_pixel == 0 || image.samples_per_pixel > 4096 ||
        (desc.light_count != 0 && desc.lights == nullptr) ||
        desc.light_count > 65536 || !finiteScalar(desc.exposure_ev) ||
        !validEnvironment(desc.environment) ||
        !validAovFlags(image.aov_flags) ||
        desc.max_path_depth > 64) {
        error = "invalid render frame descriptor";
        return false;
    }
    CameraLens lens;
    if (!readCameraLens(desc.lens, lens, error)) {
        return false;
    }
    const bool output_partial = (image.output_extent.width == 0) !=
                                (image.output_extent.height == 0);
    if (output_partial) {
        error = "output extent must be fully specified or zero";
        return false;
    }

    frame = {};
    frame.lens = lens;
    frame.extent = image.extent;
    frame.outputExtent = image.output_extent.width == 0
                             ? image.extent
                             : image.output_extent;
    frame.samples = image.samples_per_pixel;
    frame.seed = desc.random_seed;
    frame.aovFlags = image.aov_flags;
    frame.environment = desc.environment;
    frame.maxPathDepth = desc.max_path_depth == 0 ? 8u : desc.max_path_depth;
    frame.clusterGridX = desc.cluster_grid_x == 0 ? 16u : desc.cluster_grid_x;
    frame.clusterGridY = desc.cluster_grid_y == 0 ? 9u : desc.cluster_grid_y;
    frame.clusterGridZ = desc.cluster_grid_z == 0 ? 24u : desc.cluster_grid_z;
    if (!finiteScalar(desc.jitter_x_pixels) ||
        !finiteScalar(desc.jitter_y_pixels)) {
        error = "camera jitter must be finite";
        return false;
    }
    if (desc.sky != nullptr) {
        if (!validateSky(desc.sky, error)) {
            return false;
        }
        frame.sky = *desc.sky;
        frame.hasSky = true;
    }
    if (!prepareCamera(*desc.camera, image.extent, frame.camera, error)) {
        return false;
    }
    if (desc.previous_camera != nullptr) {
        if (!prepareCamera(*desc.previous_camera, image.extent,
                           frame.previousCamera, error)) {
            return false;
        }
        frame.camera.hasPrevious = true;
        frame.camera.previousView = frame.previousCamera.view;
        frame.camera.previousProjection = frame.previousCamera.projection;
    }
    if (desc.materials != nullptr) {
        frame.materials = desc.materials->state.materials();
    }
    if (!appendGeometry(desc.geometry->state, frame.materials, frame, error)) {
        return false;
    }
    if (!prepareLights(desc.lights, desc.light_count, frame.lights, error)) {
        return false;
    }
    frame.lightIndices.resize(frame.lights.size());
    for (uint32_t index = 0; index < frame.lights.size(); ++index) {
        frame.lightIndices[index] = index;
    }
    if (!buildClusterGrid(frame.extent, frame.camera.view,
                          frame.camera.projection, frame.camera.orthographic,
                          frame.camera.nearDistance, frame.camera.farDistance,
                          frame.clusterGridX, frame.clusterGridY,
                          frame.clusterGridZ, frame.lights, frame.cluster,
                          error)) {
        return false;
    }
    return true;
}

} // namespace tenon::render
