#include "render/RenderFrameData.h"

#include <cmath>

namespace tenon::render {
namespace {

bool finiteScalar(float value)
{
    return std::isfinite(value);
}

bool finiteVec(Vec3 value)
{
    return finite(value);
}

bool validCameraDesc(const TenonRenderCameraDesc& desc)
{
    if (desc.struct_size != sizeof(TenonRenderCameraDesc) ||
        !finiteVec(desc.position) || !finiteVec(desc.target) ||
        !finiteVec(desc.up) || !finiteScalar(desc.vertical_fov_degrees) ||
        !finiteScalar(desc.near_distance) ||
        !finiteScalar(desc.far_distance) ||
        !finiteScalar(desc.orthographic_height)) {
        return false;
    }
    if (desc.projection == TENON_RENDER_PROJECTION_PERSPECTIVE) {
        return desc.vertical_fov_degrees > 0.1f &&
               desc.vertical_fov_degrees < 179.0f;
    }
    return desc.projection == TENON_RENDER_PROJECTION_ORTHOGRAPHIC &&
           desc.orthographic_height > 0.0f;
}

} // namespace

bool prepareCamera(const TenonRenderCameraDesc& desc,
                   TenonRenderExtent extent, CameraRays& camera,
                   std::string& error)
{
    if (!validCameraDesc(desc) || extent.width == 0 || extent.height == 0) {
        error = "invalid camera or render extent";
        return false;
    }
    const Vec3 forward_delta = subtract(desc.target, desc.position);
    if (dot(forward_delta, forward_delta) < 1.0e-10f ||
        dot(desc.up, desc.up) < 1.0e-10f) {
        error = "camera position, target or up vector is degenerate";
        return false;
    }
    const Vec3 forward = normalize(forward_delta);
    const Vec3 right_cross = cross(forward, desc.up);
    if (dot(right_cross, right_cross) < 1.0e-10f) {
        error = "camera up vector is collinear with view direction";
        return false;
    }
    const Vec3 right = normalize(right_cross);
    const Vec3 up = normalize(cross(right, forward));
    const float aspect = static_cast<float>(extent.width) / extent.height;

    camera = {};
    camera.origin = desc.position;
    camera.nearDistance = desc.near_distance;
    camera.farDistance = desc.far_distance;
    camera.orthographic =
        desc.projection == TENON_RENDER_PROJECTION_ORTHOGRAPHIC;
    camera.view = lookAtMatrix(desc.position, desc.target, desc.up);

    if (camera.orthographic) {
        const float half_height = desc.orthographic_height * 0.5f;
        const float half_width = half_height * aspect;
        camera.topLeft =
            add(multiply(right, -half_width), multiply(up, half_height));
        camera.horizontal = multiply(right, 2.0f * half_width);
        camera.vertical = multiply(up, -2.0f * half_height);
        camera.projection = orthographicMatrix(
            desc.orthographic_height * aspect, desc.orthographic_height,
            desc.near_distance, desc.far_distance);
    } else {
        const float half_height =
            std::tan(desc.vertical_fov_degrees * 0.00872664626f);
        camera.topLeft = add(
            forward, add(multiply(right, -half_height * aspect),
                         multiply(up, half_height)));
        camera.horizontal = multiply(right, 2.0f * half_height * aspect);
        camera.vertical = multiply(up, -2.0f * half_height);
        camera.projection = perspectiveMatrix(
            desc.vertical_fov_degrees, aspect, desc.near_distance,
            desc.far_distance);
    }
    return true;
}

} // namespace tenon::render
