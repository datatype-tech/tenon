#pragma once

namespace tenon::render {

/** Primary ray loop, AOV capture, temporal filter and radiance store. */
inline constexpr const char* kVulkanOfflineMainShaderBody = R"(
void main()
{
    const vec2 launch = vec2(gl_LaunchSizeEXT.xy);
    const vec2 pixel = vec2(gl_LaunchIDEXT.xy);
    const uint pixelIndex = uint(gl_LaunchIDEXT.y) * uint(gl_LaunchSizeEXT.x) +
                            uint(gl_LaunchIDEXT.x);
    const bool orthographic = (camera.flags & 1u) != 0u;
    vec3 total = vec3(0.0);
    bool aovCaptured = false;
    vec3 aovPosition = vec3(0.0);
    vec3 aovNormal = vec3(0.0);
    vec3 aovAlbedo = vec3(0.0);
    float aovRoughness = 0.0f;
    float aovSpecularDistance = 0.0f;
    for (uint sampleIndex = 0u; sampleIndex < camera.sampleCount; ++sampleIndex) {
        const uint base = camera.seed ^ (pixelIndex * 0x9e3779b9u) ^
                          (sampleIndex * 0x85ebca6bu);
        const vec2 jitter = vec2(unitRandom(base ^ 0xa511e9b3u),
                                 unitRandom(base ^ 0x63d83595u));
        const vec2 uv = (pixel + jitter + camera.jitter) / launch;
        vec3 rayOrigin = camera.origin;
        vec3 rayDirection;
        if (orthographic) {
            rayOrigin += camera.topLeft + uv.x * camera.horizontal +
                         uv.y * camera.vertical;
            rayDirection = normalize(cross(camera.horizontal, camera.vertical));
        } else {
            rayDirection = normalize(camera.topLeft + uv.x * camera.horizontal +
                                     uv.y * camera.vertical);
        }
        if (camera.apertureRadius > 0.0) {
            applyThinLens(rayOrigin, rayDirection, base);
        }
        tenonHit.normalAndDistance = vec4(0.0, 0.0, 0.0, -1.0);
        tenonHit.geometricAndInstance = vec4(0.0);
        tenonShadow = 0.0;
        traceRayEXT(tenonTopLevel, gl_RayFlagsOpaqueEXT, 0xFF, 0, 0, 0,
                    rayOrigin, camera.nearDistance, rayDirection,
                    camera.farDistance, 0);
        if (tenonHit.normalAndDistance.w >= 0.0) {
            vec3 samplePosition;
            vec3 sampleNormal;
            vec3 sampleAlbedo;
            float sampleRoughness;
            float sampleSpecularDistance;
            total += surfaceRadiance(
                rayOrigin, rayDirection, hash32(base ^ 0xc2b2ae35u),
                samplePosition, sampleNormal, sampleAlbedo, sampleRoughness,
                sampleSpecularDistance);
            if (!aovCaptured) {
                aovPosition = samplePosition;
                aovNormal = sampleNormal;
                aovAlbedo = sampleAlbedo;
                aovRoughness = sampleRoughness;
                aovSpecularDistance = sampleSpecularDistance;
                aovCaptured = true;
            }
        } else {
            total += skyRadiance(tenonSky, camera.environment, rayDirection);
        }
    }
    vec3 filtered = total / float(camera.sampleCount);
    if (camera.exposureEv != 0.0) {
        filtered *= exp2(camera.exposureEv);
    }
    filtered = temporalFilter(filtered, aovCaptured, aovPosition);
    const float primaryDepth =
        aovCaptured ? length(aovPosition - camera.origin) : 0.0;
    imageStore(tenonRadiance, ivec2(gl_LaunchIDEXT.xy),
               vec4(filtered, primaryDepth));
    if (camera.aovFlags != 0u) {
        writeAovs(pixelIndex, aovCaptured, aovPosition, aovNormal, aovAlbedo,
                  primaryDepth, aovRoughness, vec2(0.0), aovSpecularDistance);
    }
}
)";

} // namespace tenon::render