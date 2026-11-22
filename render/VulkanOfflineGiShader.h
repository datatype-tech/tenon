#pragma once

namespace tenon::render {

/** One-bounce cosine-sampled diffuse transport for ray generation. */
inline constexpr const char* kVulkanOfflineGiShaderBody = R"(
vec3 reflectedLighting(vec3 rayOrigin, vec3 direction, uint rngSeed);

vec3 refractedLighting(vec3 position, vec3 normal, vec3 incident,
                       Material material, uint seed)
{
    const float transmission = material.params.w;
    if (transmission < 1.0e-3) {
        return vec3(0.0);
    }
    const float ior = max(material.params.z, 1.0);
    const vec3 direction =
        refract(normalize(incident), normal, 1.0 / ior);
    if (dot(direction, direction) < 1.0e-8) {
        return vec3(0.0);
    }
    const float epsilon =
        max(1.0e-5, 1.0e-5 * sqrt(max(1.0, dot(position, position))));
    tenonHit.normalAndDistance = vec4(0.0, 0.0, 0.0, -1.0);
    tenonHit.geometricAndInstance = vec4(0.0);
    traceRayEXT(tenonTopLevel,
                gl_RayFlagsOpaqueEXT | gl_RayFlagsCullBackFacingTrianglesEXT,
                0xFF, 0, 0, 0, position - normal * epsilon, epsilon, direction,
                1.0e30, 0);
    vec3 through;
    if (tenonHit.normalAndDistance.w >= 0.0) {
        through = reflectedLighting(position - normal * epsilon, direction,
                                    hash32(seed ^ 0x6a09e667u));
    } else {
        through = skyRadiance(tenonSky, camera.environment, direction);
    }
    return material.baseColor.rgb * transmission * through;
}

vec3 diffuseIndirect(vec3 position, vec3 normal, vec3 geometricNormal,
                     vec3 albedo, uint seed)
{
    if (dot(albedo, albedo) < 1.0e-6) {
        return vec3(0.0);
    }
    vec3 tangent;
    vec3 bitangent;
    orthonormalBasis(normal, tangent, bitangent);
    const float u1 = unitRandom(seed);
    const float u2 = unitRandom(seed ^ 0x27d4eb2fu);
    const float radius = sqrt(u1);
    const float phi = 6.28318530718 * u2;
    const vec3 direction = normalize(
        tangent * (radius * cos(phi)) + bitangent * (radius * sin(phi)) +
        normal * sqrt(max(0.0, 1.0 - u1)));
    const float epsilon =
        max(1.0e-5, 1.0e-5 * sqrt(max(1.0, dot(position, position))));
    tenonHit.normalAndDistance = vec4(0.0, 0.0, 0.0, -1.0);
    tenonHit.geometricAndInstance = vec4(0.0);
    traceRayEXT(tenonTopLevel, gl_RayFlagsOpaqueEXT, 0xFF, 0, 0, 0,
                position + geometricNormal * epsilon, epsilon, direction,
                1.0e30, 0);
    if (tenonHit.normalAndDistance.w >= 0.0) {
        return albedo * reflectedLighting(position + geometricNormal * epsilon,
                                          direction,
                                          hash32(seed ^ 0x165667b1u));
    }
    return albedo * skyRadiance(tenonSky, camera.environment, direction);
}

)";

} // namespace tenon::render
