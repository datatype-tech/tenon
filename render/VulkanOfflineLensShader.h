#pragma once

namespace tenon::render {

/** Thin-lens primary ray. Aperture 0 never calls this, so the pinhole ray
 * stays the one computed in the main loop. */
inline constexpr const char* kVulkanOfflineLensShaderBody = R"(
void applyThinLens(inout vec3 rayOrigin, inout vec3 rayDirection, uint seed)
{
    const vec3 right = normalize(camera.horizontal);
    const vec3 up = normalize(-camera.vertical);
    const bool orthographic = (camera.flags & 1u) != 0u;
    const vec3 forward = orthographic
        ? normalize(cross(camera.horizontal, camera.vertical))
        : normalize(camera.topLeft + 0.5 * camera.horizontal +
                    0.5 * camera.vertical);
    const float axis = dot(rayDirection, forward);
    if (abs(axis) < 1.0e-6) {
        return;
    }
    const vec3 focal = orthographic
        ? rayOrigin + forward * camera.focusDistance
        : camera.origin + rayDirection * (camera.focusDistance / axis);
    const float radius = sqrt(unitRandom(seed ^ 0x1b873593u)) *
                         camera.apertureRadius;
    const float phi = 6.28318530718 * unitRandom(seed ^ 0xcc9e2d51u);
    const vec3 offset = (right * cos(phi) + up * sin(phi)) * radius;
    const vec3 lensPoint = rayOrigin + offset;
    const vec3 delta = focal - lensPoint;
    if (dot(delta, delta) < 1.0e-12) {
        return;
    }
    rayOrigin = lensPoint;
    rayDirection = normalize(delta);
}
)";

} // namespace tenon::render
