#include "render/RenderPhysicalSky.h"

#include <algorithm>
#include <cmath>

#include "render/RenderMath.h"

namespace tenon::render {
namespace {

constexpr float kPi = 3.14159265f;
constexpr float kEarth = 6.360f;
constexpr float kAtmosphere = 6.460f;
constexpr float kRayleighScale = 0.008f;
constexpr float kMieScale = 0.0012f;
constexpr float kOzoneCenter = 0.025f;
constexpr float kOzoneWidth = 0.015f;
constexpr float kCameraLift = 0.0002f;
constexpr int kViewSamples = 16;
constexpr int kSunSamples = 8;
constexpr float kMieG = 0.8f;
constexpr float kDegreesToRadians = 0.01745329252f;

float heightOf(Vec3 point) {
    return std::max(0.0f, std::sqrt(dot(point, point)) - kEarth);
}

float rayleighDensity(float height) {
    return std::exp(-height / kRayleighScale);
}

float mieDensity(float height) {
    return std::exp(-height / kMieScale);
}

float ozoneDensity(float height) {
    return std::max(0.0f, 1.0f - std::abs(height - kOzoneCenter) / kOzoneWidth);
}

bool raySphere(Vec3 origin, Vec3 direction, float radius, float& near_t, float& far_t) {
    const float axis = dot(origin, direction);
    const float radius_term = dot(origin, origin) - radius * radius;
    const float discriminant = axis * axis - radius_term;
    if (discriminant < 0.0f) {
        return false;
    }
    const float root = std::sqrt(discriminant);
    near_t = -axis - root;
    far_t = -axis + root;
    return far_t > 0.0f;
}

Vec3 extinction(float rayleigh, float mie, float ozone) {
    const Vec3 rayleigh_beta{5.802f, 13.558f, 33.1f};
    const Vec3 mie_beta{8.396f, 8.396f, 8.396f};
    const Vec3 ozone_beta{0.650f, 1.881f, 0.085f};
    return add(add(multiply(rayleigh_beta, rayleigh), multiply(mie_beta, mie)),
               multiply(ozone_beta, ozone));
}

Vec3 expMinus(Vec3 value) {
    return {std::exp(-value.x), std::exp(-value.y), std::exp(-value.z)};
}

bool sunExtinction(Vec3 point, Vec3 sun, Vec3& out) {
    float near_t = 0.0f;
    float far_t = 0.0f;
    if (!raySphere(point, sun, kAtmosphere, near_t, far_t)) {
        return false;
    }
    const float start = std::max(near_t, 0.0f);
    const float length = far_t - start;
    if (!(length > 0.0f)) {
        return false;
    }
    const float step = length / static_cast<float>(kSunSamples);
    float rayleigh = 0.0f;
    float mie = 0.0f;
    float ozone = 0.0f;
    for (int sample = 0; sample < kSunSamples; ++sample) {
        const float distance = start + (static_cast<float>(sample) + 0.5f) * step;
        const Vec3 position = add(point, multiply(sun, distance));
        const float height = heightOf(position);
        if (std::sqrt(dot(position, position)) < kEarth) {
            return false;
        }
        rayleigh += rayleighDensity(height) * step;
        mie += mieDensity(height) * step;
        ozone += ozoneDensity(height) * step;
    }
    out = extinction(rayleigh, mie, ozone);
    return true;
}

float phaseRayleigh(float cos_theta) {
    return 3.0f / (16.0f * kPi) * (1.0f + cos_theta * cos_theta);
}

float phaseMie(float cos_theta) {
    const float g2 = kMieG * kMieG;
    const float denom = 1.0f + g2 - 2.0f * kMieG * cos_theta;
    return (1.0f - g2) / (4.0f * kPi * denom * std::sqrt(std::max(denom, 1.0e-4f)));
}

} // namespace

Vec3 physicalSkyRadiance(const TenonRenderSky& sky, Vec3 direction) {
    const Vec3 view = normalize(direction);
    const Vec3 sun = normalize(sky.sun_direction);
    const Vec3 origin{0.0f, kEarth + kCameraLift, 0.0f};
    float near_t = 0.0f;
    float far_t = 0.0f;
    if (!raySphere(origin, view, kAtmosphere, near_t, far_t)) {
        return {};
    }
    const float start = std::max(near_t, 0.0f);
    float end = far_t;
    bool hit_ground = false;
    float ground_near = 0.0f;
    float ground_far = 0.0f;
    if (raySphere(origin, view, kEarth, ground_near, ground_far) &&
        ground_near > 0.0f && ground_near < end) {
        end = ground_near;
        hit_ground = true;
    }
    const float length = end - start;
    if (!(length > 0.0f)) {
        return {};
    }

    const float step = length / static_cast<float>(kViewSamples);
    float rayleigh = 0.0f;
    float mie = 0.0f;
    float ozone = 0.0f;
    Vec3 scatter{};
    const Vec3 rayleigh_scatter{5.802f, 13.558f, 33.1f};
    const Vec3 mie_scatter{3.996f, 3.996f, 3.996f};
    const float cos_theta = dot(view, sun);
    const float rayleigh_phase = phaseRayleigh(cos_theta);
    const float mie_phase = phaseMie(cos_theta);
    for (int sample = 0; sample < kViewSamples; ++sample) {
        const float distance = start + (static_cast<float>(sample) + 0.5f) * step;
        const Vec3 position = add(origin, multiply(view, distance));
        const float height = heightOf(position);
        const float dr = rayleighDensity(height) * step;
        const float dm = mieDensity(height) * step;
        const float dox = ozoneDensity(height) * step;
        rayleigh += dr;
        mie += dm;
        ozone += dox;
        Vec3 to_sun{};
        if (!sunExtinction(position, sun, to_sun)) {
            continue;
        }
        const Vec3 transmittance =
            expMinus(add(extinction(rayleigh, mie, ozone), to_sun));
        const Vec3 coefficient = add(multiply(rayleigh_scatter, dr * rayleigh_phase),
                                     multiply(mie_scatter, dm * mie_phase));
        scatter = add(scatter, multiply(coefficient, transmittance));
    }

    const Vec3 irradiance = multiply(sky.sun_color, sky.sun_intensity);
    Vec3 radiance = multiply(scatter, irradiance);
    const float radius = sky.sun_angular_radius_degrees * kDegreesToRadians;
    const float cos_radius = std::cos(radius);
    if (!hit_ground && cos_theta >= cos_radius) {
        const float omega = std::max(2.0f * kPi * (1.0f - cos_radius), 1.0e-6f);
        const Vec3 transmitted = expMinus(extinction(rayleigh, mie, ozone));
        radiance =
            add(radiance, multiply(multiply(irradiance, transmitted), 1.0f / omega));
    }
    return radiance;
}

} // namespace tenon::render
