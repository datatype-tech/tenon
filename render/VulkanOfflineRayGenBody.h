#pragma once

namespace tenon::render {

inline constexpr const char* kVulkanOfflineRayGenBody = R"(
vec3 worldPosition(Instance instance, vec3 local)
{
    const vec4 point = vec4(local, 1.0);
    return vec3(dot(instance.row0, point), dot(instance.row1, point),
                dot(instance.row2, point));
}

Material resolveMaterial(Instance instance)
{
    if (instance.materialIndex == 0xFFFFFFFFu) {
        return fallbackMaterial(instance.baseColor.rgb);
    }
    return tenonMaterials[instance.materialIndex];
}

float traceShadow(vec3 position, vec3 geometricNormal, vec3 direction,
                  float maxDistance, float epsilon)
{
    const vec3 offsetNormal = dot(geometricNormal, direction) >= 0.0
                                  ? geometricNormal
                                  : -geometricNormal;
    tenonShadow = 0.0;
    traceRayEXT(tenonTopLevel,
                gl_RayFlagsTerminateOnFirstHitEXT |
                    gl_RayFlagsOpaqueEXT |
                    gl_RayFlagsSkipClosestHitShaderEXT,
                0xFF, 0, 0, 0, position + offsetNormal * epsilon, epsilon,
                direction, maxDistance, 1);
    return tenonShadow;
}

vec3 directLighting(Material material, vec3 position, vec3 normal,
                    vec3 geometricNormal, vec3 wo, uint rngSeed)
{
    vec3 direct = vec3(0.0);
    const float epsilon =
        max(1.0e-5, 1.0e-5 * sqrt(max(1.0, dot(position, position))));
    for (uint index = 0u; index < camera.lightCount; ++index) {
        const Light light = tenonLights[index];
        vec3 toLight;
        vec3 radiance;
        float maxDistance;
        if (!evalLight(light, position, toLight, radiance, maxDistance)) {
            continue;
        }
        const float cosine = dot(normal, toLight);
        if (cosine <= 0.0) {
            continue;
        }
        float visibility = 1.0;
        if (light.params.z > 0.5) {
            const uint type = uint(light.direction.w + 0.5);
            if (type == 1u && light.params.w > 1.0e-5) {
                const float cosMax = cos(light.params.w);
                const uint lightSeed = hash32(rngSeed ^ (index * 0x9e3779b9u));
                float sum = 0.0;
                for (uint cone = 0u; cone < 4u; ++cone) {
                    const vec3 sampleDirection = sampleCone(
                        toLight, cosMax, lightSeed ^ (cone * 0x85ebca6bu));
                    sum += traceShadow(position, geometricNormal,
                                       sampleDirection, 1.0e30, epsilon);
                }
                visibility = sum * 0.25;
            } else {
                visibility = traceShadow(position, geometricNormal, toLight,
                                         maxDistance, epsilon);
            }
        }
        if (visibility > 0.0) {
            direct += evalBrdf(material, normal, wo, toLight) * radiance *
                      (cosine * visibility);
        }
    }
    return direct;
}

vec3 reflectedLighting(vec3 rayOrigin, vec3 direction, uint rngSeed)
{
    const Instance instance =
        tenonInstances[uint(tenonHit.geometricAndInstance.w + 0.5)];
    Material material = resolveMaterial(instance);
    vec3 normal = tenonHit.normalAndDistance.xyz;
    vec3 geometricNormal = tenonHit.geometricAndInstance.xyz;
    if (dot(geometricNormal, direction) > 0.0) {
        geometricNormal = -geometricNormal;
    }
    if (dot(normal, direction) > 0.0) {
        normal = -normal;
    }
    if (dot(geometricNormal, geometricNormal) < 1.0e-12) {
        geometricNormal = normal;
    }
    if (dot(normal, normal) < 1.0e-12) {
        normal = geometricNormal;
    }
    if (!(dot(normal, normal) > 0.0)) {
        return material.emissive.rgb;
    }
    normal = normalize(normal);
    geometricNormal = normalize(geometricNormal);
    const vec3 position =
        rayOrigin + tenonHit.normalAndDistance.w * direction;
    const vec3 wo = -direction;
    const float transmission = material.params.w;
    const vec3 diffuseColor = material.baseColor.rgb *
                              (1.0 - material.params.x) *
                              (1.0 - transmission);
    vec3 radiance = material.emissive.rgb;
    radiance += directLighting(material, position, normal, geometricNormal,
                               wo, rngSeed);
    radiance += diffuseColor *
                skyRadiance(tenonSky, camera.environment, normal);
    return radiance;
}

vec3 surfaceRadiance(vec3 rayOrigin, vec3 rayDirection, uint rngSeed,
                     out vec3 aovPosition, out vec3 aovNormal,
                     out vec3 aovAlbedo, out float aovRoughness,
                     out float aovSpecularDistance)
{
    const Instance instance =
        tenonInstances[uint(tenonHit.geometricAndInstance.w + 0.5)];
    Material material = resolveMaterial(instance);
    vec3 normal = tenonHit.normalAndDistance.xyz;
    vec3 geometricNormal = tenonHit.geometricAndInstance.xyz;
    if (dot(geometricNormal, rayDirection) > 0.0) {
        geometricNormal = -geometricNormal;
    }
    if (dot(normal, rayDirection) > 0.0) {
        normal = -normal;
    }
    if (dot(geometricNormal, geometricNormal) < 1.0e-12) {
        geometricNormal = normal;
    }
    if (dot(normal, normal) < 1.0e-12) {
        normal = geometricNormal;
    }
    if (!(dot(normal, normal) > 0.0)) {
        return material.emissive.rgb;
    }
    normal = normalize(normal);
    geometricNormal = normalize(geometricNormal);
    const float hitDistance = tenonHit.normalAndDistance.w;
    const vec3 position = rayOrigin + hitDistance * rayDirection;
    if (material.params.y > 0.20 && material.params.x < 0.80) {
        const vec3 axis = abs(normal);
        const vec2 surfaceUv = axis.x > max(axis.y, axis.z)
                                   ? position.zy
                                   : (axis.z > axis.y ? position.xy
                                                       : position.xz);
        const float fine = noiseSky(surfaceUv * 7.0 + vec2(3.7, 1.9));
        const float broad = noiseSky(surfaceUv * 1.3 + vec2(9.1, 4.3));
        material.baseColor.rgb *= mix(0.90, 1.08, fine * 0.55 + broad * 0.45);
        if (position.y < 0.05 && normal.y > 0.7) {
            const vec2 tileUv = position.xz / 1.35;
            const vec2 tileCell = floor(tileUv);
            const vec2 tileLocal = fract(tileUv);
            const float edge = min(min(tileLocal.x, 1.0 - tileLocal.x),
                                   min(tileLocal.y, 1.0 - tileLocal.y));
            const float grout = 1.0 - smoothstep(0.012, 0.045, edge);
            const float tileTone =
                0.82 + 0.20 * hashSky(tileCell + vec2(0.17, 0.43));
            material.baseColor.rgb *=
                tileTone * (1.0 - 0.52 * grout);
        }
    }
    aovPosition = position;
    aovNormal = normal;
    aovAlbedo = material.baseColor.rgb;
    aovSpecularDistance = 0.0;
    const float epsilon =
        max(1.0e-5, 1.0e-5 * sqrt(max(1.0, dot(position, position))));
    const vec3 wo = -rayDirection;
    const float metallic = material.params.x;
    const float roughness = material.params.y;
    aovRoughness = roughness;
    const float transmission = material.params.w;
    const vec3 diffuseColor =
        material.baseColor.rgb * (1.0 - metallic) * (1.0 - transmission);

    vec3 radiance = material.emissive.rgb;
    radiance += directLighting(material, position, normal, geometricNormal,
                               wo, rngSeed);
    radiance += diffuseColor * 0.35 *
                skyRadiance(tenonSky, camera.environment, normal);
    if (transmission < 0.98) {
        radiance += diffuseIndirect(position, normal, geometricNormal,
                                    diffuseColor,
                                    hash32(rngSeed ^ 0x9e3779b9u));
    }
    radiance += refractedLighting(position, normal, rayDirection, material,
                                  hash32(rngSeed ^ 0xbb67ae85u));

    const vec3 f0 = mix(vec3(0.04), material.baseColor.rgb,
                        vec3(metallic));
    const vec3 fresnel =
        fresnelSchlick(max(dot(wo, normal), 0.0), f0);
    const float glossyAngle = roughness * roughness * 0.55;
    const vec3 mirrorDirection = reflect(rayDirection, normal);
    const vec3 reflectionDirection =
        glossyAngle > 1.0e-4
            ? sampleCone(mirrorDirection, cos(glossyAngle),
                         hash32(rngSeed ^ 0x7f4a7c15u))
            : mirrorDirection;
    tenonHit.normalAndDistance = vec4(0.0, 0.0, 0.0, -1.0);
    tenonHit.geometricAndInstance = vec4(0.0);
    traceRayEXT(tenonTopLevel, gl_RayFlagsOpaqueEXT, 0xFF, 0, 0, 0,
                position + normal * epsilon, epsilon, reflectionDirection,
                1.0e30, 0);
    vec3 reflected;
    if (tenonHit.normalAndDistance.w >= 0.0) {
        aovSpecularDistance = tenonHit.normalAndDistance.w;
        reflected = reflectedLighting(position + normal * epsilon,
                                      reflectionDirection,
                                      hash32(rngSeed ^ 0x51ed270bu));
    } else {
        reflected = skyRadiance(tenonSky, camera.environment,
                                reflectionDirection);
    }
    const float smoothness = 1.0 - clamp(roughness, 0.0, 1.0);
    const float reflective = max(clamp(metallic, 0.0, 1.0),
                                 clamp(transmission, 0.0, 1.0));
    const float gloss = smoothness * smoothness * reflective;
    radiance += fresnel * reflected * gloss;
    if (gloss <= 1.0e-4) {
        aovSpecularDistance = 0.0;
    }
    return radiance;
}
)";

} // namespace tenon::render
