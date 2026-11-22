#pragma once

#include <cmath>

#include "render/RenderMath.h"

namespace tenon::render {

/* Row-major matrices with row-vector convention: p' = p * M. View space looks
 * down -Z, and clip-space w is -view_z for perspective. */
struct Mat4 {
    float m[16]{};
};

inline Mat4 identityMatrix()
{
    Mat4 result;
    result.m[0] = 1.0f;
    result.m[5] = 1.0f;
    result.m[10] = 1.0f;
    result.m[15] = 1.0f;
    return result;
}

inline Mat4 multiplyMatrix(const Mat4& a, const Mat4& b)
{
    Mat4 result;
    for (uint32_t row = 0; row < 4; ++row) {
        for (uint32_t column = 0; column < 4; ++column) {
            float value = 0.0f;
            for (uint32_t k = 0; k < 4; ++k) {
                value += a.m[row * 4 + k] * b.m[k * 4 + column];
            }
            result.m[row * 4 + column] = value;
        }
    }
    return result;
}

inline Vec3 transformPoint(const Mat4& matrix, Vec3 point)
{
    const float x = point.x * matrix.m[0] + point.y * matrix.m[4] +
                    point.z * matrix.m[8] + matrix.m[12];
    const float y = point.x * matrix.m[1] + point.y * matrix.m[5] +
                    point.z * matrix.m[9] + matrix.m[13];
    const float z = point.x * matrix.m[2] + point.y * matrix.m[6] +
                    point.z * matrix.m[10] + matrix.m[14];
    const float w = point.x * matrix.m[3] + point.y * matrix.m[7] +
                    point.z * matrix.m[11] + matrix.m[15];
    if (std::abs(w) > 1.0e-20f && std::abs(w - 1.0f) > 1.0e-6f) {
        return {x / w, y / w, z / w};
    }
    return {x, y, z};
}

inline Vec3 transformVector(const Mat4& matrix, Vec3 vector)
{
    return {vector.x * matrix.m[0] + vector.y * matrix.m[4] +
                vector.z * matrix.m[8],
            vector.x * matrix.m[1] + vector.y * matrix.m[5] +
                vector.z * matrix.m[9],
            vector.x * matrix.m[2] + vector.y * matrix.m[6] +
                vector.z * matrix.m[10]};
}

inline Mat4 lookAtMatrix(Vec3 position, Vec3 target, Vec3 up)
{
    const Vec3 forward = normalize(subtract(target, position));
    const Vec3 right = normalize(cross(forward, up));
    const Vec3 cameraUp = cross(right, forward);
    Mat4 result = identityMatrix();
    result.m[0] = right.x;
    result.m[1] = right.y;
    result.m[2] = right.z;
    result.m[3] = 0.0f;
    result.m[4] = cameraUp.x;
    result.m[5] = cameraUp.y;
    result.m[6] = cameraUp.z;
    result.m[7] = 0.0f;
    result.m[8] = -forward.x;
    result.m[9] = -forward.y;
    result.m[10] = -forward.z;
    result.m[11] = 0.0f;
    result.m[12] = -dot(right, position);
    result.m[13] = -dot(cameraUp, position);
    result.m[14] = dot(forward, position);
    result.m[15] = 1.0f;
    return result;
}

inline Mat4 perspectiveMatrix(float fov_y_degrees, float aspect,
                              float near_distance, float far_distance)
{
    const float scale_y =
        1.0f / std::tan(fov_y_degrees * 0.00872664626f);
    const float scale_x = scale_y / aspect;
    const float range = near_distance - far_distance;
    Mat4 result;
    result.m[0] = scale_x;
    result.m[5] = scale_y;
    result.m[10] = (far_distance + near_distance) / range;
    result.m[11] = -1.0f;
    result.m[14] = 2.0f * far_distance * near_distance / range;
    return result;
}

inline Mat4 orthographicMatrix(float width, float height,
                               float near_distance, float far_distance)
{
    const float range = far_distance - near_distance;
    Mat4 result = identityMatrix();
    result.m[0] = 2.0f / width;
    result.m[5] = 2.0f / height;
    result.m[10] = -2.0f / range;
    result.m[14] = -(far_distance + near_distance) / range;
    return result;
}

inline bool projectWorldToPixel(Vec3 world, const Mat4& view,
                                const Mat4& projection, TenonRenderExtent extent,
                                TenonRenderVec2& pixel)
{
    const Mat4 view_projection = multiplyMatrix(view, projection);
    const float x = world.x * view_projection.m[0] +
                    world.y * view_projection.m[4] +
                    world.z * view_projection.m[8] + view_projection.m[12];
    const float y = world.x * view_projection.m[1] +
                    world.y * view_projection.m[5] +
                    world.z * view_projection.m[9] + view_projection.m[13];
    const float w = world.x * view_projection.m[3] +
                    world.y * view_projection.m[7] +
                    world.z * view_projection.m[11] + view_projection.m[15];
    if (!std::isfinite(w) || std::abs(w) < 1.0e-12f) {
        return false;
    }
    const float ndc_x = x / w;
    const float ndc_y = y / w;
    pixel.x = (ndc_x * 0.5f + 0.5f) * extent.width;
    pixel.y = (0.5f - ndc_y * 0.5f) * extent.height;
    return std::isfinite(pixel.x) && std::isfinite(pixel.y);
}

} // namespace tenon::render
