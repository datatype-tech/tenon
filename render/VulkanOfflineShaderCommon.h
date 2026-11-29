#pragma once

namespace tenon::render {

/** Shared GLSL declarations and PBR/sky helpers for all offline stages. */
inline constexpr const char* kVulkanOfflineStagePrefix = R"(
#version 460
#extension GL_EXT_ray_tracing : require
)";

inline constexpr const char* kVulkanOfflineShaderCommon = R"(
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
    vec4 sunDirection; /* xyz, enabled. */
    vec4 sunColor; /* rgb, intensity. */
    vec4 params; /* cos sun radius, horizon exponent, sun radius, pad. */
};

struct HitPayload {
    vec4 normalAndDistance; /* Smooth normal xyz, hit distance w. */
    vec4 geometricAndInstance; /* Face normal xyz, instance index w. */
};

uint hash32(uint value)
{
    value ^= value >> 16;
    value *= 0x7feb352du;
    value ^= value >> 15;
    value *= 0x846ca68bu;
    value ^= value >> 16;
    return value;
}

float unitRandom(uint value)
{
    return float(hash32(value) >> 8) * (1.0 / 16777216.0);
}

void orthonormalBasis(vec3 normal, out vec3 tangent, out vec3 bitangent)
{
    const float sign = normal.z >= 0.0 ? 1.0 : -1.0;
    const float a = -1.0 / (sign + normal.z);
    const float b = normal.x * normal.y * a;
    tangent = vec3(1.0 + sign * normal.x * normal.x * a, sign * b,
                   -sign * normal.x);
    bitangent = vec3(b, sign + normal.y * normal.y * a, -normal.y);
}

Material fallbackMaterial(vec3 color)
{
    Material material;
    material.baseColor = vec4(color, 1.0);
    material.emissive = vec4(0.0);
    material.params = vec4(0.0, 0.65, 1.5, 0.0);
    return material;
}

vec3 fresnelSchlick(float cosTheta, vec3 f0)
{
    const float value = clamp(1.0 - cosTheta, 0.0, 1.0);
    const float value2 = value * value;
    return f0 + (vec3(1.0) - f0) * value2 * value2 * value;
}

float ggxDistribution(float noH, float alpha)
{
    const float a2 = alpha * alpha;
    const float d = noH * noH * (a2 - 1.0) + 1.0;
    return a2 / (3.14159265359 * d * d);
}

float smithG1(float noV, float alpha)
{
    const float a2 = alpha * alpha;
    return 2.0 * noV /
           (noV + sqrt(a2 + (1.0 - a2) * noV * noV));
}

vec3 evalBrdf(Material material, vec3 normal, vec3 wo, vec3 wi)
{
    const float noL = dot(normal, wi);
    const float noV = dot(normal, wo);
    if (noL <= 0.0 || noV <= 0.0) {
        return vec3(0.0);
    }
    const float metallic = material.params.x;
    const float roughness = material.params.y;
    const float transmission = material.params.w;
    const vec3 diffuseColor =
        material.baseColor.rgb * (1.0 - metallic) * (1.0 - transmission);
    const vec3 halfVector = normalize(wo + wi);
    const float noH = max(dot(normal, halfVector), 0.0);
    const float voH = max(dot(wo, halfVector), 0.0);
    const vec3 f0 =
        mix(vec3(0.04), material.baseColor.rgb, vec3(metallic));
    const float alpha = max(roughness * roughness, 1.0e-4);
    const float d = ggxDistribution(noH, alpha);
    const float g = smithG1(noL, alpha) * smithG1(noV, alpha);
    const vec3 fresnel = fresnelSchlick(voH, f0);
    const vec3 specular = fresnel * (d * g / (4.0 * noL * noV));
    return diffuseColor * 0.31830988618 + specular;
}

float rangeAttenuation(float distance, float range)
{
    if (range <= 0.0) {
        return 1.0;
    }
    const float x = clamp(distance / range, 0.0, 1.0);
    const float x2 = x * x;
    const float window = max(0.0, 1.0 - x2 * x2);
    return window * window;
}

float spotAttenuation(float cosAngle, float cosInner, float cosOuter)
{
    if (cosAngle <= cosOuter) {
        return 0.0;
    }
    if (cosAngle >= cosInner) {
        return 1.0;
    }
    const float t =
        (cosAngle - cosOuter) / max(cosInner - cosOuter, 1.0e-6);
    return t * t * (3.0 - 2.0 * t);
}

float hashSky(vec2 value)
{
    value = fract(value * vec2(0.1031, 0.1030));
    value += dot(value, value.yx + 33.33);
    return fract((value.x + value.y) * value.x);
}

float noiseSky(vec2 value)
{
    const vec2 cell = floor(value);
    const vec2 local = fract(value);
    const vec2 blend = local * local * (3.0 - 2.0 * local);
    const float a = hashSky(cell);
    const float b = hashSky(cell + vec2(1.0, 0.0));
    const float c = hashSky(cell + vec2(0.0, 1.0));
    const float d = hashSky(cell + vec2(1.0, 1.0));
    return mix(mix(a, b, blend.x), mix(c, d, blend.x), blend.y);
}

float cloudFbm(vec2 value)
{
    float sum = 0.0;
    float amplitude = 0.55;
    for (uint octave = 0u; octave < 4u; ++octave) {
        sum += noiseSky(value) * amplitude;
        value = value * 2.03 + vec2(17.1, 9.2);
        amplitude *= 0.5;
    }
    return sum;
}

/* Procedural surface detail. There are no texture samples yet, so the pattern
 * is evaluated in world space from the pattern id and its world-space repeat. */
vec3 surfaceDetail(vec3 albedo, vec4 detail, vec3 position, vec3 normal)
{
    const uint pattern = uint(detail.x + 0.5);
    if (pattern == 0u) {
        return albedo;
    }
    const float scale = max(detail.y, 1.0e-3);
    const vec3 axis = abs(normal);
    const vec2 uv = axis.x > max(axis.y, axis.z)
                        ? position.zy
                        : (axis.z > axis.y ? position.xy : position.xz);
    const float k = 6.2831853f / scale;
    if (pattern == 1u) {
        const float fibre = noiseSky(vec2(uv.x * k * 0.12, uv.y * k * 3.0));
        const float grain = 0.5 + 0.5 * sin(uv.y * k * 0.55 + fibre * 2.0);
        const float hard = smoothstep(0.18, 0.99, grain);
        return albedo * mix(0.68, 1.05, hard * 0.82 + fibre * 0.18);
    }
    if (pattern == 2u) {
        const float speck = noiseSky(uv * k * 6.0);
        const float drift = noiseSky(uv * k * 0.4 + vec2(11.0, 7.0));
        return albedo * mix(0.78, 1.08, speck * 0.45 + drift * 0.55);
    }
    if (pattern == 3u) {
        const vec2 tileUv = uv / scale;
        const vec2 cell = floor(tileUv);
        const vec2 local = fract(tileUv);
        const float edge = min(min(local.x, 1.0 - local.x),
                               min(local.y, 1.0 - local.y));
        const float grout = 1.0 - smoothstep(0.015, 0.055, edge);
        const float tone = 0.80 + 0.24 * hashSky(cell + vec2(0.17, 0.43));
        return albedo * tone * (1.0 - 0.55 * grout);
    }
    const float brush = noiseSky(vec2(uv.x * k * 14.0, uv.y * k * 0.35));
    return albedo * mix(0.84, 1.10, brush);
}

vec3 skyRadiance(Sky sky, vec3 environment, vec3 direction)
{
    if (sky.params.w < 0.5) {
        return environment;
    }
    const vec3 dir = normalize(direction);
    const float height = clamp(dir.y, -1.0, 1.0);
    vec3 color;
    if (height >= 0.0) {
        const float t = pow(height, sky.params.y);
        color = mix(sky.horizon.rgb, sky.zenith.rgb, t);
        const vec2 cloudUv =
            dir.xz / max(dir.y + 0.12, 0.03) * 1.35 +
            vec2(0.27, 0.11);
        const float density = cloudFbm(cloudUv * 1.45);
        const float cloud = smoothstep(0.52, 0.78, density) *
                            smoothstep(0.015, 0.20, dir.y);
        const vec3 cloudColor = mix(vec3(0.48, 0.55, 0.64),
                                    vec3(0.94, 0.94, 0.93), cloud);
        color = mix(color, cloudColor, cloud * 0.48);
    } else {
        const float t = pow(-height, sky.params.y);
        color = mix(sky.horizon.rgb, sky.ground.rgb, t);
    }
    const vec3 sun = normalize(sky.sunDirection.xyz);
    const float cosAngle = dot(dir, sun);
    if (cosAngle >= sky.params.x) {
        color += sky.sunColor.rgb * sky.sunColor.w;
    } else {
        color += sky.sunColor.rgb * pow(max(cosAngle, 0.0), 10.0) *
                 sky.sunColor.w * 0.06;
    }
    return color;
}

vec3 sampleCone(vec3 direction, float cosMax, uint seed)
{
    const float u1 = unitRandom(seed);
    const float u2 = unitRandom(seed ^ 0x68bc21ebu);
    vec3 tangent;
    vec3 bitangent;
    orthonormalBasis(direction, tangent, bitangent);
    const float cosTheta = 1.0 - u1 * (1.0 - cosMax);
    const float sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
    const float phi = 6.28318530718 * u2;
    return normalize(direction * cosTheta +
                     tangent * (sinTheta * cos(phi)) +
                     bitangent * (sinTheta * sin(phi)));
}

bool evalLight(Light light, vec3 position, out vec3 toLight,
               out vec3 radiance, out float maxDistance)
{
    const uint type = uint(light.direction.w + 0.5);
    if (type == 1u) {
        toLight = normalize(-light.direction.xyz);
        radiance = light.radiance.rgb;
        maxDistance = 1.0e30;
        return dot(radiance, radiance) > 0.0;
    }
    const vec3 delta = light.position.xyz - position;
    const float distanceSquared = dot(delta, delta);
    if (!(distanceSquared > 1.0e-12)) {
        return false;
    }
    const float distance = sqrt(distanceSquared);
    if (light.position.w > 0.0 && distance >= light.position.w) {
        return false;
    }
    toLight = delta / distance;
    float attenuation = 1.0 / distanceSquared;
    attenuation *= rangeAttenuation(distance, light.position.w);
    if (type == 3u) {
        const float cosAngle =
            dot(normalize(-light.direction.xyz), toLight);
        attenuation *=
            spotAttenuation(cosAngle, light.params.x, light.params.y);
    }
    if (!(attenuation > 0.0)) {
        return false;
    }
    radiance = light.radiance.rgb * attenuation;
    maxDistance = max(1.0e-4, distance - 1.0e-4);
    return dot(radiance, radiance) > 0.0;
}
)";

} // namespace tenon::render