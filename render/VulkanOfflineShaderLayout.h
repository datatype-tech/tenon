#pragma once

namespace tenon::render {

/** Version and ray-tracing extension for every offline stage. */
inline constexpr const char* kVulkanOfflineStagePrefix = R"(
#version 460
#extension GL_EXT_ray_tracing : require
)";

/** Stage preamble and std430 records shared by every offline stage.
 * VulkanOfflineGpuLayout.h mirrors the records. Shading helpers are
 * appended once in vulkanOfflineShaderCommon(). */
inline constexpr const char* kVulkanOfflineShaderLayout = R"(
struct Instance {
    vec4 baseColor;
    vec4 row0;
    vec4 row1;
    vec4 row2;
    vec4 inverseScale;
    uint meshIndex;
    uint materialIndex;
    uint pad0;
    uint pad1;
};

struct Mesh {
    uint indexOffset;
    uint vertexOffset;
    uint primitiveCount;
    uint pad;
};

struct Material {
    vec4 baseColor;
    vec4 emissive;
    vec4 params; /* metallic, roughness, ior, transmission. */
    vec4 detail; /* surface pattern, world scale, pad, pad. */
};

struct Light {
    vec4 position; /* xyz, range. */
    vec4 direction; /* xyz, type. */
    vec4 radiance; /* color times intensity. */
    vec4 params; /* cos inner, cos outer, casts shadow, angular radius. */
};

struct Sky {
    vec4 zenith;
    vec4 horizon;
    vec4 ground;
    vec4 sunDirection; /* xyz, mode: 1 gradient, 2 physical. */
    vec4 sunColor; /* rgb, intensity. */
    vec4 params; /* cos sun radius, horizon exponent, sun radius, pad. */
};

struct HitPayload {
    vec4 normalAndDistance; /* Smooth normal xyz, hit distance w. */
    vec4 geometricAndInstance; /* Face normal xyz, instance index w. */
};
)";

} // namespace tenon::render
