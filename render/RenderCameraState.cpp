#include "render/RenderCameraState.h"

#include <cmath>

namespace tenon::render {
namespace {

bool finite(float value)
{
    return std::isfinite(value);
}

bool finite(TenonRenderVec3 value)
{
    return finite(value.x) && finite(value.y) && finite(value.z);
}

bool validLookAt(TenonRenderVec3 position, TenonRenderVec3 target,
                 TenonRenderVec3 up)
{
    if (!finite(position) || !finite(target) || !finite(up)) {
        return false;
    }
    const double dx = static_cast<double>(target.x) - position.x;
    const double dy = static_cast<double>(target.y) - position.y;
    const double dz = static_cast<double>(target.z) - position.z;
    const double ux = up.x;
    const double uy = up.y;
    const double uz = up.z;
    const double direction_length = std::sqrt(dx * dx + dy * dy + dz * dz);
    const double up_length = std::sqrt(ux * ux + uy * uy + uz * uz);
    if (direction_length == 0.0 || up_length == 0.0 ||
        !std::isfinite(direction_length) || !std::isfinite(up_length)) {
        return false;
    }
    const double cx = dy * uz - dz * uy;
    const double cy = dz * ux - dx * uz;
    const double cz = dx * uy - dy * ux;
    const double cross_length = std::sqrt(cx * cx + cy * cy + cz * cz);
    return std::isfinite(cross_length) &&
           cross_length > direction_length * up_length * 1.0e-7;
}

bool validProjection(TenonRenderProjection projection, float fov,
                     float orthographic_height, float near_distance,
                     float far_distance)
{
    if (projection != TENON_RENDER_PROJECTION_PERSPECTIVE &&
        projection != TENON_RENDER_PROJECTION_ORTHOGRAPHIC) {
        return false;
    }
    if (!finite(near_distance) || !finite(far_distance) ||
        near_distance <= 0.0f || far_distance <= near_distance) {
        return false;
    }
    if (projection == TENON_RENDER_PROJECTION_PERSPECTIVE) {
        return finite(fov) && fov > 0.1f && fov < 179.0f;
    }
    return finite(orthographic_height) && orthographic_height > 0.0f;
}

} // namespace

CameraState::CameraState() noexcept
{
    desc.struct_size = sizeof(TenonRenderCameraDesc);
    desc.position = {0.0f, 0.0f, 2.0f};
    desc.target = {0.0f, 0.0f, 0.0f};
    desc.up = {0.0f, 1.0f, 0.0f};
    desc.vertical_fov_degrees = 45.0f;
    desc.near_distance = 0.01f;
    desc.far_distance = 1000.0f;
    desc.orthographic_height = 2.0f;
    desc.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;
}

bool CameraState::set(const TenonRenderCameraDesc& value, std::string& error)
{
    if (value.struct_size != sizeof(TenonRenderCameraDesc) ||
        !validLookAt(value.position, value.target, value.up) ||
        !validProjection(value.projection, value.vertical_fov_degrees,
                         value.orthographic_height, value.near_distance,
                         value.far_distance)) {
        error = "invalid camera descriptor";
        return false;
    }
    desc = value;
    return true;
}

bool CameraState::setLookAt(TenonRenderVec3 position, TenonRenderVec3 target,
                            TenonRenderVec3 up, std::string& error)
{
    if (!validLookAt(position, target, up)) {
        error = "invalid or collinear camera look-at vectors";
        return false;
    }
    desc.position = position;
    desc.target = target;
    desc.up = up;
    return true;
}

bool CameraState::setProjection(TenonRenderProjection projection,
                                float vertical_fov_degrees,
                                float orthographic_height, float near_distance,
                                float far_distance, std::string& error)
{
    if (!validProjection(projection, vertical_fov_degrees,
                         orthographic_height, near_distance, far_distance)) {
        error = "invalid camera projection or clipping distances";
        return false;
    }
    desc.projection = projection;
    desc.vertical_fov_degrees = vertical_fov_degrees;
    desc.orthographic_height = orthographic_height;
    desc.near_distance = near_distance;
    desc.far_distance = far_distance;
    return true;
}

} // namespace tenon::render
