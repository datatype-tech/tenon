#pragma once

namespace tenon::render {

/** Ray generation bindings, push constants and payloads. */
inline constexpr const char* kVulkanOfflineRayGenBindings = R"(
layout(set = 0, binding = 0) uniform accelerationStructureEXT tenonTopLevel;
layout(set = 0, binding = 1, rgba32f) uniform image2D tenonRadiance;

layout(set = 0, binding = 2, std430) readonly buffer TenonInstances {
    Instance tenonInstances[];
};
layout(set = 0, binding = 3, std430) readonly buffer TenonMeshes {
    Mesh tenonMeshes[];
};
layout(set = 0, binding = 4, std430) readonly buffer TenonPositions {
    vec4 tenonPositions[];
};
layout(set = 0, binding = 5, std430) readonly buffer TenonIndices {
    uint tenonIndices[];
};
layout(set = 0, binding = 6, std430) readonly buffer TenonLights {
    Light tenonLights[];
};
layout(set = 0, binding = 7, std430) readonly buffer TenonNormals {
    vec4 tenonNormals[];
};
layout(set = 0, binding = 8, std430) readonly buffer TenonMaterials {
    Material tenonMaterials[];
};
layout(set = 0, binding = 9, std430) readonly buffer TenonSky {
    Sky tenonSky;
};
layout(set = 0, binding = 10, std430) writeonly buffer TenonAov0 {
    vec4 tenonAov0[];
};
layout(set = 0, binding = 11, std430) writeonly buffer TenonAov1 {
    vec4 tenonAov1[];
};
layout(set = 0, binding = 12, std430) writeonly buffer TenonAov2 {
    vec4 tenonAov2[];
};
layout(set = 0, binding = 14, rgba32f) uniform image2D tenonHistory;
layout(set = 0, binding = 13, std430) readonly buffer TenonCameraHistory {
    vec4 currentViewProjection[4];
    vec4 previousViewProjection[4];
    uint hasPreviousCamera;
    uint historyPad0;
    uint historyPad1;
    uint historyPad2;
} history;

layout(push_constant) uniform TenonCamera {
    layout(offset = 0) vec3 origin;
    layout(offset = 12) float nearDistance;
    layout(offset = 16) vec3 topLeft;
    layout(offset = 28) float farDistance;
    layout(offset = 32) vec3 horizontal;
    layout(offset = 44) uint sampleCount;
    layout(offset = 48) vec3 vertical;
    layout(offset = 60) uint flags;
    layout(offset = 64) vec3 environment;
    layout(offset = 76) uint seed;
    layout(offset = 80) uint lightCount;
    layout(offset = 84) uint aovFlags;
    layout(offset = 88) uint temporalEnabled;
    layout(offset = 92) uint pad0;
    layout(offset = 96) vec2 jitter;
    layout(offset = 104) float apertureRadius;
    layout(offset = 108) float focusDistance;
    layout(offset = 112) float exposureEv;
} camera;

layout(location = 0) rayPayloadEXT HitPayload tenonHit;
layout(location = 1) rayPayloadEXT float tenonShadow;
)";

} // namespace tenon::render
