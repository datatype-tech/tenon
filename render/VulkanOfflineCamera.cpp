#include "render/VulkanOfflineCamera.h"

#include <cmath>
#include <cstring>

#include "render/RenderCameraMath.h"
#include "render/RenderMath.h"

namespace tenon::render {
namespace {

bool finiteScalar(float value)
{
    return std::isfinite(value);
}

bool validCommonCamera(const TenonRenderCameraDesc& desc,
                       TenonRenderExtent extent, Vec3& forward, Vec3& right,
                       Vec3& up, std::string& error)
{
    if (desc.struct_size != sizeof(TenonRenderCameraDesc) || extent.width == 0 ||
        extent.height == 0) {
        error = "invalid camera descriptor or render extent";
        return false;
    }
    const Vec3 forward_delta = subtract(desc.target, desc.position);
    if (!finite(desc.position) || !finite(desc.target) || !finite(desc.up) ||
        !finite(forward_delta) || !finiteScalar(desc.near_distance) ||
        !finiteScalar(desc.far_distance) || desc.near_distance <= 0.0f ||
        desc.far_distance <= desc.near_distance ||
        dot(forward_delta, forward_delta) < 1.0e-10f ||
        dot(desc.up, desc.up) < 1.0e-10f) {
        error = "invalid camera parameters";
        return false;
    }
    forward = normalize(forward_delta);
    const Vec3 right_cross = cross(forward, desc.up);
    if (dot(right_cross, right_cross) < 1.0e-10f) {
        error = "camera up vector is collinear with view direction";
        return false;
    }
    right = normalize(right_cross);
    up = normalize(cross(right, forward));
    return true;
}

void storeVec3(float* destination, Vec3 value)
{
    destination[0] = value.x;
    destination[1] = value.y;
    destination[2] = value.z;
}

} // namespace

bool buildOfflineCamera(const TenonRenderCameraDesc& desc,
                        TenonRenderExtent extent,
                        VulkanOfflinePushConstants& out, std::string& error)
{
    Vec3 forward{};
    Vec3 right{};
    Vec3 up{};
    if (!validCommonCamera(desc, extent, forward, right, up, error)) {
        return false;
    }

    VulkanOfflinePushConstants camera{};
    storeVec3(camera.origin, desc.position);
    camera.near_distance = desc.near_distance;
    camera.far_distance = desc.far_distance;
    const float aspect =
        static_cast<float>(extent.width) / static_cast<float>(extent.height);
    const bool orthographic =
        desc.projection == TENON_RENDER_PROJECTION_ORTHOGRAPHIC;
    if (orthographic) {
        if (!finiteScalar(desc.orthographic_height) ||
            desc.orthographic_height <= 0.0f) {
            error = "invalid orthographic camera height";
            return false;
        }
        const float half_height = desc.orthographic_height * 0.5f;
        const float half_width = half_height * aspect;
        storeVec3(camera.top_left,
                  add(multiply(right, -half_width), multiply(up, half_height)));
        storeVec3(camera.horizontal, multiply(right, 2.0f * half_width));
        storeVec3(camera.vertical, multiply(up, -2.0f * half_height));
        camera.flags = kVulkanOfflineFlagOrthographic;
    } else {
        if (!finiteScalar(desc.vertical_fov_degrees) ||
            desc.vertical_fov_degrees <= 0.1f ||
            desc.vertical_fov_degrees >= 179.0f) {
            error = "invalid camera field of view";
            return false;
        }
        const float half_height =
            std::tan(desc.vertical_fov_degrees * 0.00872664626f);
        storeVec3(camera.top_left,
                  add(forward, add(multiply(right, -half_height * aspect),
                                   multiply(up, half_height))));
        storeVec3(camera.horizontal,
                  multiply(right, 2.0f * half_height * aspect));
        storeVec3(camera.vertical, multiply(up, -2.0f * half_height));
        camera.flags = 0;
    }
    out = camera;
    return true;
}

} // namespace tenon::render

namespace tenon::render {
namespace {

void storeMatrix(float* destination, const Mat4& matrix)
{
    for (uint32_t index = 0; index < 16; ++index) {
        destination[index] = matrix.m[index];
    }
}

bool cameraMatrices(const TenonRenderCameraDesc& desc,
                    TenonRenderExtent extent, Mat4& view, Mat4& projection,
                    std::string& error)
{
    Vec3 forward{};
    Vec3 right{};
    Vec3 up{};
    if (!validCommonCamera(desc, extent, forward, right, up, error)) {
        return false;
    }
    const float aspect = static_cast<float>(extent.width) / extent.height;
    view = lookAtMatrix(desc.position, desc.target, desc.up);
    if (desc.projection == TENON_RENDER_PROJECTION_ORTHOGRAPHIC) {
        if (!finiteScalar(desc.orthographic_height) ||
            desc.orthographic_height <= 0.0f) {
            error = "invalid orthographic camera height";
            return false;
        }
        projection = orthographicMatrix(desc.orthographic_height * aspect,
                                        desc.orthographic_height,
                                        desc.near_distance,
                                        desc.far_distance);
    } else {
        if (!finiteScalar(desc.vertical_fov_degrees) ||
            desc.vertical_fov_degrees <= 0.1f ||
            desc.vertical_fov_degrees >= 179.0f) {
            error = "invalid camera field of view";
            return false;
        }
        projection = perspectiveMatrix(desc.vertical_fov_degrees, aspect,
                                       desc.near_distance,
                                       desc.far_distance);
    }
    return true;
}

} // namespace

bool buildOfflineCameraHistory(const TenonRenderCameraDesc& current,
                               const TenonRenderCameraDesc* previous,
                               TenonRenderExtent extent,
                               VulkanOfflineGpuCameraHistory& out,
                               std::string& error)
{
    Mat4 view;
    Mat4 projection;
    if (!cameraMatrices(current, extent, view, projection, error)) {
        return false;
    }
    out = {};
    storeMatrix(out.current_view_projection,
                multiplyMatrix(view, projection));
    if (previous != nullptr) {
        Mat4 previous_view;
        Mat4 previous_projection;
        if (!cameraMatrices(*previous, extent, previous_view,
                            previous_projection, error)) {
            error = "invalid previous camera: " + error;
            return false;
        }
        storeMatrix(out.previous_view_projection,
                    multiplyMatrix(previous_view, previous_projection));
        out.has_previous = 1;
    } else {
        storeMatrix(out.previous_view_projection,
                    multiplyMatrix(view, projection));
    }
    return true;
}

} // namespace tenon::render
