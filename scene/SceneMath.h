#pragma once

#include <cmath>

namespace tenon::scene {

/* Right-handed, +Y up. Matrices are column-major with column vectors, so
 * matrixMultiply(parent, local) composes a parent transform with a local one. */
struct Vec3 {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
};

struct Quat {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
    float w = 1.0f;
};

struct Mat4 {
    float m[16] = {1.0f, 0.0f, 0.0f, 0.0f,
                   0.0f, 1.0f, 0.0f, 0.0f,
                   0.0f, 0.0f, 1.0f, 0.0f,
                   0.0f, 0.0f, 0.0f, 1.0f};
};

inline Vec3 add(Vec3 a, Vec3 b)
{
    return {a.x + b.x, a.y + b.y, a.z + b.z};
}

inline Vec3 subtract(Vec3 a, Vec3 b)
{
    return {a.x - b.x, a.y - b.y, a.z - b.z};
}

inline Vec3 multiply(Vec3 value, float scalar)
{
    return {value.x * scalar, value.y * scalar, value.z * scalar};
}

inline float dot(Vec3 a, Vec3 b)
{
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

inline Vec3 cross(Vec3 a, Vec3 b)
{
    return {a.y * b.z - a.z * b.y,
            a.z * b.x - a.x * b.z,
            a.x * b.y - a.y * b.x};
}

inline bool finite(Vec3 value)
{
    return std::isfinite(value.x) && std::isfinite(value.y) &&
           std::isfinite(value.z);
}

inline bool normalizeQuaternion(const Quat& input, Quat& output)
{
    const float lengthSquared =
        input.x * input.x + input.y * input.y + input.z * input.z +
        input.w * input.w;
    if (!std::isfinite(lengthSquared) || lengthSquared < 1.0e-12f) {
        return false;
    }
    const float inverse = 1.0f / std::sqrt(lengthSquared);
    output = {input.x * inverse, input.y * inverse, input.z * inverse,
              input.w * inverse};
    return true;
}

inline Quat quatMultiply(const Quat& a, const Quat& b)
{
    return {a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
            a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
            a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
            a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z};
}

inline Vec3 rotate(const Quat& rotation, Vec3 value)
{
    const Vec3 axis{rotation.x, rotation.y, rotation.z};
    const Vec3 twiceCross = multiply(cross(axis, value), 2.0f);
    return add(value, add(multiply(twiceCross, rotation.w),
                          cross(axis, twiceCross)));
}

inline Quat quatFromAxisAngle(Vec3 axis, float radians)
{
    const float lengthSquared = dot(axis, axis);
    if (!std::isfinite(lengthSquared) || lengthSquared < 1.0e-20f) {
        return {};
    }
    const float inverseLength = 1.0f / std::sqrt(lengthSquared);
    const float halfAngle = radians * 0.5f;
    const float sine = std::sin(halfAngle);
    return {axis.x * inverseLength * sine, axis.y * inverseLength * sine,
            axis.z * inverseLength * sine, std::cos(halfAngle)};
}

inline Mat4 trsMatrix(Vec3 position, Quat rotation, Vec3 scale)
{
    Quat normalized;
    if (!normalizeQuaternion(rotation, normalized)) {
        normalized = {};
    }
    const float x = normalized.x;
    const float y = normalized.y;
    const float z = normalized.z;
    const float w = normalized.w;
    const float xx = x * x;
    const float yy = y * y;
    const float zz = z * z;
    const float xy = x * y;
    const float xz = x * z;
    const float yz = y * z;
    const float xw = x * w;
    const float yw = y * w;
    const float zw = z * w;

    Mat4 result{};
    result.m[0] = (1.0f - 2.0f * (yy + zz)) * scale.x;
    result.m[1] = (2.0f * (xy + zw)) * scale.x;
    result.m[2] = (2.0f * (xz - yw)) * scale.x;
    result.m[4] = (2.0f * (xy - zw)) * scale.y;
    result.m[5] = (1.0f - 2.0f * (xx + zz)) * scale.y;
    result.m[6] = (2.0f * (yz + xw)) * scale.y;
    result.m[8] = (2.0f * (xz + yw)) * scale.z;
    result.m[9] = (2.0f * (yz - xw)) * scale.z;
    result.m[10] = (1.0f - 2.0f * (xx + yy)) * scale.z;
    result.m[12] = position.x;
    result.m[13] = position.y;
    result.m[14] = position.z;
    return result;
}

inline Mat4 matrixMultiply(const Mat4& a, const Mat4& b)
{
    Mat4 result{};
    for (int column = 0; column < 4; ++column) {
        for (int row = 0; row < 4; ++row) {
            float sum = 0.0f;
            for (int k = 0; k < 4; ++k) {
                sum += a.m[k * 4 + row] * b.m[column * 4 + k];
            }
            result.m[column * 4 + row] = sum;
        }
    }
    return result;
}

inline Vec3 transformPoint(const Mat4& matrix, Vec3 point)
{
    return {matrix.m[0] * point.x + matrix.m[4] * point.y +
                matrix.m[8] * point.z + matrix.m[12],
            matrix.m[1] * point.x + matrix.m[5] * point.y +
                matrix.m[9] * point.z + matrix.m[13],
            matrix.m[2] * point.x + matrix.m[6] * point.y +
                matrix.m[10] * point.z + matrix.m[14]};
}

inline Vec3 transformDirection(const Mat4& matrix, Vec3 direction)
{
    return {matrix.m[0] * direction.x + matrix.m[4] * direction.y +
                matrix.m[8] * direction.z,
            matrix.m[1] * direction.x + matrix.m[5] * direction.y +
                matrix.m[9] * direction.z,
            matrix.m[2] * direction.x + matrix.m[6] * direction.y +
                matrix.m[10] * direction.z};
}

} // namespace tenon::scene
