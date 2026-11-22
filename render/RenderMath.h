#pragma once

#include <cmath>

#include "tenon/render/RenderTypes.h"

namespace tenon::render {

using Vec3 = TenonRenderVec3;

inline Vec3 add(Vec3 a, Vec3 b)
{
    return {a.x + b.x, a.y + b.y, a.z + b.z};
}

inline Vec3 subtract(Vec3 a, Vec3 b)
{
    return {a.x - b.x, a.y - b.y, a.z - b.z};
}

inline Vec3 multiply(Vec3 a, float scalar)
{
    return {a.x * scalar, a.y * scalar, a.z * scalar};
}

inline Vec3 multiply(Vec3 a, Vec3 b)
{
    return {a.x * b.x, a.y * b.y, a.z * b.z};
}

inline float dot(Vec3 a, Vec3 b)
{
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

inline Vec3 cross(Vec3 a, Vec3 b)
{
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z,
            a.x * b.y - a.y * b.x};
}

inline bool finite(Vec3 a)
{
    return std::isfinite(a.x) && std::isfinite(a.y) && std::isfinite(a.z);
}

inline Vec3 normalize(Vec3 a)
{
    return multiply(a, 1.0f / std::sqrt(dot(a, a)));
}

inline Vec3 rotateVector(Vec3 value, TenonRenderQuaternion rotation)
{
    const float inverse = 1.0f / std::sqrt(
        rotation.x * rotation.x + rotation.y * rotation.y +
        rotation.z * rotation.z + rotation.w * rotation.w);
    rotation.x *= inverse;
    rotation.y *= inverse;
    rotation.z *= inverse;
    rotation.w *= inverse;
    const Vec3 axis{rotation.x, rotation.y, rotation.z};
    const Vec3 tangent = multiply(cross(axis, value), 2.0f);
    return add(value,
               add(multiply(tangent, rotation.w), cross(axis, tangent)));
}

inline Vec3 transformPoint(Vec3 value, const TenonRenderTransform& transform)
{
    return add(transform.position,
               rotateVector(multiply(value, transform.scale),
                            transform.rotation));
}

inline Vec3 transformNormal(Vec3 value, const TenonRenderTransform& transform)
{
    const Vec3 inverse_scale{1.0f / transform.scale.x,
                             1.0f / transform.scale.y,
                             1.0f / transform.scale.z};
    return normalize(rotateVector(multiply(value, inverse_scale),
                                  transform.rotation));
}

inline float linearToSrgb(float value)
{
    value = value < 0.0f ? 0.0f : value;
    return value <= 0.0031308f
               ? 12.92f * value
               : 1.055f * std::pow(value, 1.0f / 2.4f) - 0.055f;
}

} // namespace tenon::render
