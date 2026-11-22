#pragma once

namespace tenon::mortis {

inline constexpr const char* kMortisRayGenShader = R"(
#version 460
#extension GL_EXT_ray_tracing : require

layout(set = 0, binding = 0) uniform accelerationStructureEXT mortisTopLevel;
layout(set = 0, binding = 1, rgba8) uniform image2D mortisRadiance;
layout(push_constant) uniform MortisCamera {
    vec3 origin; float pad0;
    vec3 lowerLeft; float pad1;
    vec3 horizontal; float pad2;
    vec3 vertical; float pad3;
} camera;

layout(location = 0) rayPayloadEXT vec3 mortisPayload;

void main()
{
    vec2 uv = (vec2(gl_LaunchIDEXT.xy) + vec2(0.5)) /
              vec2(gl_LaunchSizeEXT.xy);
    vec3 direction = camera.lowerLeft + uv.x * camera.horizontal +
                     uv.y * camera.vertical - camera.origin;
    mortisPayload = vec3(0.02, 0.025, 0.04);
    traceRayEXT(mortisTopLevel, gl_RayFlagsOpaqueEXT, 0xFF, 0, 0, 0,
                camera.origin, 0.001, normalize(direction), 100.0, 0);
    imageStore(mortisRadiance, ivec2(gl_LaunchIDEXT.xy),
               vec4(mortisPayload, 1.0));
}
)";

inline constexpr const char* kMortisMissShader = R"(
#version 460
#extension GL_EXT_ray_tracing : require

layout(location = 0) rayPayloadInEXT vec3 mortisPayload;

void main()
{
    mortisPayload = vec3(0.02, 0.025, 0.04);
}
)";

inline constexpr const char* kMortisClosestHitShader = R"(
#version 460
#extension GL_EXT_ray_tracing : require

layout(location = 0) rayPayloadInEXT vec3 mortisPayload;

void main()
{
    mortisPayload = vec3(0.95, 0.42, 0.14);
}
)";

} // namespace tenon::mortis
