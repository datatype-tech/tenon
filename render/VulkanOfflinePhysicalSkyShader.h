#pragma once

namespace tenon::render {

/* Same single-scattering march as RenderPhysicalSky.cpp. The disk is only
 * the transmitted sun. */
inline constexpr const char* kVulkanOfflinePhysicalSkyShader = R"(
const float kPhysicalPi = 3.14159265;
const float kPhysicalEarth = 6.360;
const float kPhysicalAtmosphere = 6.460;
const float kPhysicalRayleighScale = 0.008;
const float kPhysicalMieScale = 0.0012;
const float kPhysicalOzoneCenter = 0.025;
const float kPhysicalOzoneWidth = 0.015;
const float kPhysicalCameraLift = 0.0002;
const int kPhysicalViewSamples = 16;
const int kPhysicalSunSamples = 8;
const float kPhysicalMieG = 0.8;

float physicalHeight(vec3 point)
{
    return max(0.0, length(point) - kPhysicalEarth);
}

float physicalRayleighDensity(float height)
{
    return exp(-height / kPhysicalRayleighScale);
}

float physicalMieDensity(float height)
{
    return exp(-height / kPhysicalMieScale);
}

float physicalOzoneDensity(float height)
{
    return max(0.0, 1.0 - abs(height - kPhysicalOzoneCenter) /
                              kPhysicalOzoneWidth);
}

bool physicalRaySphere(vec3 origin, vec3 direction, float radius,
                       out float nearT, out float farT)
{
    const float axis = dot(origin, direction);
    const float radiusTerm = dot(origin, origin) - radius * radius;
    const float discriminant = axis * axis - radiusTerm;
    if (discriminant < 0.0) {
        return false;
    }
    const float root = sqrt(discriminant);
    nearT = -axis - root;
    farT = -axis + root;
    return farT > 0.0;
}

vec3 physicalExtinction(float rayleigh, float mie, float ozone)
{
    const vec3 rayleighBeta = vec3(5.802, 13.558, 33.1);
    const vec3 mieBeta = vec3(8.396);
    const vec3 ozoneBeta = vec3(0.650, 1.881, 0.085);
    return rayleighBeta * rayleigh + mieBeta * mie + ozoneBeta * ozone;
}

bool physicalSunExtinction(vec3 point, vec3 sun, out vec3 extinction)
{
    float nearT = 0.0;
    float farT = 0.0;
    if (!physicalRaySphere(point, sun, kPhysicalAtmosphere, nearT, farT)) {
        return false;
    }
    const float start = max(nearT, 0.0);
    const float rayLength = farT - start;
    if (!(rayLength > 0.0)) {
        return false;
    }
    const float stepLength = rayLength / float(kPhysicalSunSamples);
    float rayleigh = 0.0;
    float mie = 0.0;
    float ozone = 0.0;
    for (int index = 0; index < kPhysicalSunSamples; ++index) {
        const float distance = start + (float(index) + 0.5) * stepLength;
        const vec3 position = point + sun * distance;
        if (length(position) < kPhysicalEarth) {
            return false;
        }
        const float height = physicalHeight(position);
        rayleigh += physicalRayleighDensity(height) * stepLength;
        mie += physicalMieDensity(height) * stepLength;
        ozone += physicalOzoneDensity(height) * stepLength;
    }
    extinction = physicalExtinction(rayleigh, mie, ozone);
    return true;
}

float physicalPhaseRayleigh(float cosTheta)
{
    return 3.0 / (16.0 * kPhysicalPi) * (1.0 + cosTheta * cosTheta);
}

float physicalPhaseMie(float cosTheta)
{
    const float g2 = kPhysicalMieG * kPhysicalMieG;
    const float denom = 1.0 + g2 - 2.0 * kPhysicalMieG * cosTheta;
    return (1.0 - g2) /
           (4.0 * kPhysicalPi * denom * sqrt(max(denom, 1.0e-4)));
}

vec3 physicalSkyRadiance(Sky sky, vec3 direction)
{
    const vec3 view = normalize(direction);
    const vec3 sun = normalize(sky.sunDirection.xyz);
    const vec3 origin = vec3(0.0, kPhysicalEarth + kPhysicalCameraLift, 0.0);
    float nearT = 0.0;
    float farT = 0.0;
    if (!physicalRaySphere(origin, view, kPhysicalAtmosphere, nearT, farT)) {
        return vec3(0.0);
    }
    const float start = max(nearT, 0.0);
    float endT = farT;
    bool hitGround = false;
    float groundNear = 0.0;
    float groundFar = 0.0;
    if (physicalRaySphere(origin, view, kPhysicalEarth, groundNear, groundFar) &&
        groundNear > 0.0 && groundNear < endT) {
        endT = groundNear;
        hitGround = true;
    }
    const float rayLength = endT - start;
    if (!(rayLength > 0.0)) {
        return vec3(0.0);
    }
    const float stepLength = rayLength / float(kPhysicalViewSamples);
    float rayleigh = 0.0;
    float mie = 0.0;
    float ozone = 0.0;
    vec3 scatter = vec3(0.0);
    const vec3 rayleighScatter = vec3(5.802, 13.558, 33.1);
    const vec3 mieScatter = vec3(3.996);
    const float cosTheta = dot(view, sun);
    const float rayleighPhase = physicalPhaseRayleigh(cosTheta);
    const float miePhase = physicalPhaseMie(cosTheta);
    for (int index = 0; index < kPhysicalViewSamples; ++index) {
        const float distance = start + (float(index) + 0.5) * stepLength;
        const vec3 position = origin + view * distance;
        const float height = physicalHeight(position);
        const float dr = physicalRayleighDensity(height) * stepLength;
        const float dm = physicalMieDensity(height) * stepLength;
        const float dox = physicalOzoneDensity(height) * stepLength;
        rayleigh += dr;
        mie += dm;
        ozone += dox;
        vec3 toSun = vec3(0.0);
        if (!physicalSunExtinction(position, sun, toSun)) {
            continue;
        }
        const vec3 transmittance =
            exp(-(physicalExtinction(rayleigh, mie, ozone) + toSun));
        const vec3 coefficient =
            rayleighScatter * (dr * rayleighPhase) + mieScatter * (dm * miePhase);
        scatter += coefficient * transmittance;
    }
    const vec3 irradiance = sky.sunColor.rgb * sky.sunColor.w;
    vec3 radiance = scatter * irradiance;
    const float cosRadius = cos(sky.params.z);
    if (!hitGround && cosTheta >= cosRadius) {
        const float omega = max(2.0 * kPhysicalPi * (1.0 - cosRadius), 1.0e-6);
        const vec3 transmitted = exp(-physicalExtinction(rayleigh, mie, ozone));
        radiance += irradiance * transmitted / omega;
    }
    return radiance;
}
)";

} // namespace tenon::render
