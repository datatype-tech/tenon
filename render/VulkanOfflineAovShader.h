#pragma once

namespace tenon::render {

/** AOV stores shared by the ray generation stage. */
inline constexpr const char* kVulkanOfflineAovShaderBody = R"(
bool previousPixel(vec3 position, out vec2 pixel)
{
    if (history.hasPreviousCamera == 0u) {
        return false;
    }
    const vec4 world = vec4(position, 1.0);
    const vec4 clip =
        vec4(dot(history.previousViewProjection[0], world),
             dot(history.previousViewProjection[1], world),
             dot(history.previousViewProjection[2], world),
             dot(history.previousViewProjection[3], world));
    if (abs(clip.w) <= 1.0e-8) {
        return false;
    }
    pixel = (clip.xy / clip.w * 0.5 + 0.5) * vec2(gl_LaunchSizeEXT.xy);
    return true;
}

void writeAovs(uint pixelIndex, bool hit, vec3 position, vec3 normal,
               vec3 albedo, float depth, float roughness, vec2 motion,
               float specularDistance)
{
    if (camera.aovFlags == 0u) {
        return;
    }
    vec3 aovNormal = vec3(0.0);
    vec3 aovAlbedo = vec3(0.0);
    float aovDepth = 0.0;
    float aovRoughness = 0.0;
    float aovSpecularDistance = 0.0;
    if (hit) {
        aovNormal = normal;
        aovAlbedo = albedo;
        aovDepth = depth;
        aovRoughness = roughness;
        aovSpecularDistance = specularDistance;
        vec2 previous;
        if (previousPixel(position, previous)) {
            motion = previous - (vec2(gl_LaunchIDEXT.xy) + 0.5);
        }
    }
    tenonAov0[pixelIndex] = vec4(aovDepth, aovRoughness, motion);
    tenonAov1[pixelIndex] = vec4(aovNormal, aovSpecularDistance);
    tenonAov2[pixelIndex] = vec4(aovAlbedo, 1.0);
}

)";

} // namespace tenon::render
