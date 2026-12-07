#pragma once

#include <cmath>
#include <cstdint>
#include <string>

#include "render/RenderMath.h"
#include "tenon/render/RenderCamera.h"

namespace tenon::render {

/* Sensor exposure and thin-lens aperture shared by the CPU reference path.
 * Aperture 0 and exposure 0 leave the caller's ray and radiance untouched. */
struct CameraLens {
    float exposureEv = 0.0f;
    float focusDistance = 1.0f;
    float apertureRadius = 0.0f;
};

inline bool readCameraLens(const TenonRenderCameraLensDesc* desc, CameraLens& lens,
                           std::string& error) {
    lens = {};
    if (desc == nullptr) {
        return true;
    }
    if (desc->struct_size != sizeof(TenonRenderCameraLensDesc) ||
        !std::isfinite(desc->exposure_ev) || !std::isfinite(desc->focus_distance) ||
        !std::isfinite(desc->aperture_radius) || desc->exposure_ev > 64.0f ||
        desc->exposure_ev < -64.0f || desc->aperture_radius < 0.0f ||
        (desc->aperture_radius > 0.0f && desc->focus_distance <= 0.0f)) {
        error = "invalid camera lens";
        return false;
    }
    lens.exposureEv = desc->exposure_ev;
    lens.focusDistance = desc->focus_distance;
    lens.apertureRadius = desc->aperture_radius;
    return true;
}

inline void applyCameraExposure(Vec3& color, float exposure_ev) {
    if (exposure_ev == 0.0f) {
        return;
    }
    const float scale = std::exp2(exposure_ev);
    color.x *= scale;
    color.y *= scale;
    color.z *= scale;
}

inline float lensUnit(uint64_t seed) {
    uint64_t value = seed * 0x9e3779b97f4a7c15ULL;
    value ^= value >> 30;
    value *= 0xbf58476d1ce4e5b9ULL;
    value ^= value >> 27;
    value *= 0x94d049bb133111ebULL;
    value ^= value >> 31;
    return static_cast<float>(value >> 40) * (1.0f / 16777216.0f);
}

/* Uniform disk sample through the focal plane. Each sample keeps its full
 * radiance; the pixel average is the aperture integral. */
inline void applyThinLens(Vec3 camera_origin, Vec3 top_left, Vec3 horizontal,
                          Vec3 vertical, bool orthographic, float aperture, float focus,
                          uint64_t sample_key, Vec3& origin, Vec3& direction) {
    if (!(aperture > 0.0f)) {
        return;
    }
    const Vec3 right = normalize(horizontal);
    const Vec3 up = normalize(multiply(vertical, -1.0f));
    const Vec3 forward = orthographic
                             ? normalize(cross(horizontal, vertical))
                             : normalize(add(top_left, add(multiply(horizontal, 0.5f),
                                                           multiply(vertical, 0.5f))));
    const float axis = dot(direction, forward);
    if (!std::isfinite(axis) || std::fabs(axis) < 1.0e-6f) {
        return;
    }
    const Vec3 focal = orthographic
                           ? add(origin, multiply(forward, focus))
                           : add(camera_origin, multiply(direction, focus / axis));
    const float radius = std::sqrt(lensUnit(sample_key)) * aperture;
    const float phi = 6.28318530718f * lensUnit(sample_key ^ 0x51ed270bULL);
    const Vec3 offset = add(multiply(right, radius * std::cos(phi)),
                            multiply(up, radius * std::sin(phi)));
    const Vec3 lens_point = add(origin, offset);
    const Vec3 delta = subtract(focal, lens_point);
    const float length_squared = dot(delta, delta);
    if (!std::isfinite(length_squared) || length_squared < 1.0e-12f) {
        return;
    }
    origin = lens_point;
    direction = normalize(delta);
}

} // namespace tenon::render
