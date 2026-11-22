#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>

#include "render/RenderCameraMath.h"
#include "render/RenderMaterialState.h"

namespace tenon::render {

/* PCG32 with a fixed stream; every pixel owns an independent generator. */
struct Rng {
    uint64_t state = 0x853c49e6748fea9bULL;
    uint64_t inc = 0xda3e39cb94b95bdbULL;

    explicit Rng(uint64_t seed = 0) noexcept
    {
        state += seed;
        nextU32();
    }

    uint32_t nextU32() noexcept
    {
        const uint64_t old = state;
        state = old * 6364136223846793005ULL + inc;
        const uint32_t xorshifted =
            static_cast<uint32_t>(((old >> 18u) ^ old) >> 27u);
        const uint32_t rot = static_cast<uint32_t>(old >> 59u);
        return (xorshifted >> rot) | (xorshifted << ((-rot) & 31));
    }

    float nextFloat() noexcept
    {
        return static_cast<float>(nextU32() >> 8) * (1.0f / 16777216.0f);
    }

    TenonRenderVec2 next2() noexcept
    {
        return {nextFloat(), nextFloat()};
    }
};

struct BsdfSample {
    Vec3 direction{};
    Vec3 weight{};
    float pdf = 0.0f;
    bool specular = false;
    bool valid = false;
};

inline void orthonormalBasis(Vec3 normal, Vec3& tangent, Vec3& bitangent)
{
    const float sign = normal.z >= 0.0f ? 1.0f : -1.0f;
    const float a = -1.0f / (sign + normal.z);
    const float b = normal.x * normal.y * a;
    tangent = {1.0f + sign * normal.x * normal.x * a, sign * b,
               -sign * normal.x};
    bitangent = {b, sign + normal.y * normal.y * a, -normal.y};
}

inline Vec3 cosineHemisphere(Vec3 normal, Rng& rng)
{
    const TenonRenderVec2 uv = rng.next2();
    const float radius = std::sqrt(uv.x);
    const float phi = 6.28318530718f * uv.y;
    const Vec3 local{radius * std::cos(phi), radius * std::sin(phi),
                     std::sqrt(std::max(0.0f, 1.0f - uv.x))};
    Vec3 tangent;
    Vec3 bitangent;
    orthonormalBasis(normal, tangent, bitangent);
    return normalize(add(multiply(tangent, local.x),
                         add(multiply(bitangent, local.y),
                             multiply(normal, local.z))));
}

inline float ggxDistribution(float no_h, float alpha)
{
    const float a2 = alpha * alpha;
    const float d = no_h * no_h * (a2 - 1.0f) + 1.0f;
    return a2 / (3.14159265359f * d * d);
}

inline float smithG1(float no_v, float alpha)
{
    const float a2 = alpha * alpha;
    return 2.0f * no_v /
           (no_v + std::sqrt(a2 + (1.0f - a2) * no_v * no_v));
}

inline Vec3 sampleGgxHalf(Vec3 normal, Vec3 wo, float roughness, Rng& rng)
{
    const float alpha = std::max(roughness * roughness, 1.0e-4f);
    const TenonRenderVec2 uv = rng.next2();
    const float phi = 6.28318530718f * uv.x;
    const float cos_theta = std::sqrt(
        std::max(0.0f, (1.0f - uv.y) /
                           (1.0f + (alpha * alpha - 1.0f) * uv.y)));
    const float sin_theta = std::sqrt(std::max(0.0f, 1.0f - cos_theta *
                                                          cos_theta));
    const Vec3 local{sin_theta * std::cos(phi), sin_theta * std::sin(phi),
                     cos_theta};
    Vec3 tangent;
    Vec3 bitangent;
    orthonormalBasis(normal, tangent, bitangent);
    Vec3 half_vector = normalize(add(multiply(tangent, local.x),
                                     add(multiply(bitangent, local.y),
                                         multiply(normal, local.z))));
    if (dot(half_vector, wo) <= 0.0f) {
        half_vector = normal;
    }
    return half_vector;
}

inline Vec3 reflectDirection(Vec3 incident, Vec3 normal)
{
    return subtract(incident, multiply(normal, 2.0f * dot(incident, normal)));
}

inline bool refractDirection(Vec3 incident, Vec3 normal, float eta,
                             Vec3& transmitted)
{
    const float cos_i = std::clamp(dot(incident, normal), -1.0f, 1.0f);
    const float sin2_t = eta * eta * (1.0f - cos_i * cos_i);
    if (sin2_t >= 1.0f) {
        return false;
    }
    const float cos_t = std::sqrt(1.0f - sin2_t);
    transmitted = normalize(add(multiply(incident, eta),
                                multiply(normal, eta * cos_i - cos_t)));
    return true;
}

inline float fresnelSchlick(float cos_theta, float f0)
{
    const float value = std::clamp(1.0f - cos_theta, 0.0f, 1.0f);
    const float value2 = value * value;
    return f0 + (1.0f - f0) * value2 * value2 * value;
}

inline Vec3 fresnelSchlick(Vec3 cos_theta, Vec3 f0)
{
    const Vec3 value = {std::clamp(1.0f - cos_theta.x, 0.0f, 1.0f),
                        std::clamp(1.0f - cos_theta.y, 0.0f, 1.0f),
                        std::clamp(1.0f - cos_theta.z, 0.0f, 1.0f)};
    const Vec3 value2 = multiply(value, value);
    const Vec3 value4 = multiply(value2, value2);
    return add(f0, multiply(subtract({1.0f, 1.0f, 1.0f}, f0), value4));
}

inline float fresnelDielectric(float cos_i, float eta)
{
    const float sin2_t = eta * eta * (1.0f - cos_i * cos_i);
    if (sin2_t >= 1.0f) {
        return 1.0f;
    }
    const float cos_t = std::sqrt(1.0f - sin2_t);
    const float rs = (eta * cos_i - cos_t) / (eta * cos_i + cos_t);
    const float rp = (cos_i - eta * cos_t) / (cos_i + eta * cos_t);
    return 0.5f * (rs * rs + rp * rp);
}

inline Vec3 evalBrdf(const Material& material, Vec3 normal, Vec3 wo,
                     Vec3 wi)
{
    const float no_l = dot(normal, wi);
    const float no_v = dot(normal, wo);
    if (no_l <= 0.0f || no_v <= 0.0f) {
        return {};
    }
    const Vec3 diffuse_color = multiply(
        material.baseColor, (1.0f - material.metallic) *
                                (1.0f - material.transmission));
    Vec3 result = multiply(diffuse_color, 0.31830988618f);
    const Vec3 half_vector = normalize(add(wo, wi));
    const float no_h = std::max(dot(normal, half_vector), 0.0f);
    const float vo_h = std::max(dot(wo, half_vector), 0.0f);
    const Vec3 f0 = add({0.04f, 0.04f, 0.04f},
                        multiply(subtract(material.baseColor,
                                          {0.04f, 0.04f, 0.04f}),
                                 material.metallic));
    const float alpha = std::max(material.roughness * material.roughness,
                                 1.0e-4f);
    const float d = ggxDistribution(no_h, alpha);
    const float g = smithG1(no_l, alpha) * smithG1(no_v, alpha);
    const Vec3 fresnel = fresnelSchlick({vo_h, vo_h, vo_h}, f0);
    const Vec3 specular =
        multiply(fresnel, d * g / (4.0f * no_l * no_v));
    return add(result, specular);
}

inline BsdfSample sampleBsdf(const Material& material, Vec3 normal, Vec3 wo,
                             Rng& rng, bool front_face)
{
    BsdfSample sample;
    if (material.transmission > 0.0f &&
        rng.nextFloat() < material.transmission) {
        const float eta = front_face ? 1.0f / material.ior : material.ior;
        Vec3 transmitted;
        if (!refractDirection(multiply(wo, -1.0f), normal, eta,
                              transmitted)) {
            transmitted = reflectDirection(multiply(wo, -1.0f), normal);
        }
        sample.direction = transmitted;
        sample.weight = material.baseColor;
        sample.pdf = 1.0f;
        sample.specular = true;
        sample.valid = dot(sample.weight, sample.weight) > 0.0f;
        return sample;
    }

    const Vec3 f0 = add({0.04f, 0.04f, 0.04f},
                        multiply(subtract(material.baseColor,
                                          {0.04f, 0.04f, 0.04f}),
                                 material.metallic));
    const float specular_probability = std::clamp(
        std::max({f0.x, f0.y, f0.z}) + material.metallic * 0.25f, 0.05f,
        0.95f);
    if (rng.nextFloat() < specular_probability) {
        const Vec3 half_vector =
            sampleGgxHalf(normal, wo, material.roughness, rng);
        const Vec3 direction =
            reflectDirection(multiply(wo, -1.0f), half_vector);
        const float no_l = dot(normal, direction);
        const float no_v = dot(normal, wo);
        const float no_h = std::max(dot(normal, half_vector), 0.0f);
        const float vo_h = std::max(dot(wo, half_vector), 0.0f);
        if (no_l <= 0.0f || no_v <= 0.0f || vo_h <= 0.0f || no_h <= 0.0f) {
            return sample;
        }
        const float alpha = std::max(material.roughness * material.roughness,
                                     1.0e-4f);
        const float d = ggxDistribution(no_h, alpha);
        const float g = smithG1(no_l, alpha) * smithG1(no_v, alpha);
        const Vec3 fresnel = fresnelSchlick({vo_h, vo_h, vo_h}, f0);
        const Vec3 weight =
            multiply(fresnel,
                     g * vo_h / (no_v * no_h * specular_probability));
        sample.direction = direction;
        sample.weight = weight;
        sample.pdf = d * no_h / (4.0f * vo_h);
        sample.specular = true;
        sample.valid = std::isfinite(weight.x) && std::isfinite(weight.y) &&
                       std::isfinite(weight.z) &&
                       (weight.x > 0.0f || weight.y > 0.0f ||
                        weight.z > 0.0f);
        return sample;
    }

    const Vec3 direction = cosineHemisphere(normal, rng);
    const Vec3 diffuse_color = multiply(
        material.baseColor, (1.0f - material.metallic) *
                                (1.0f - material.transmission));
    sample.direction = direction;
    sample.weight =
        multiply(diffuse_color, 1.0f / (1.0f - specular_probability));
    sample.pdf = std::max(dot(normal, direction), 0.0f) *
                 0.31830988618f;
    sample.specular = false;
    sample.valid = std::isfinite(sample.weight.x) &&
                   (sample.weight.x > 0.0f || sample.weight.y > 0.0f ||
                    sample.weight.z > 0.0f);
    return sample;
}

inline float luminance(Vec3 value)
{
    return 0.2126f * value.x + 0.7152f * value.y + 0.0722f * value.z;
}

} // namespace tenon::render
