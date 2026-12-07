#include "render/RenderLighting.h"

#include <algorithm>
#include <cmath>

#include "render/RenderPhysicalSky.h"
#include "render/RenderSampling.h"

namespace tenon::render {
namespace {

bool colorValid(Vec3 color)
{
    return finite(color) && color.x >= 0.0f && color.y >= 0.0f &&
           color.z >= 0.0f && color.x <= 1.0e6f && color.y <= 1.0e6f &&
           color.z <= 1.0e6f;
}

float rangeAttenuation(float distance, float range)
{
    if (range <= 0.0f) {
        return 1.0f;
    }
    const float x = std::clamp(distance / range, 0.0f, 1.0f);
    const float x2 = x * x;
    const float window = std::max(0.0f, 1.0f - x2 * x2);
    return window * window;
}

float spotAttenuation(float cos_angle, float cos_inner, float cos_outer)
{
    if (cos_angle <= cos_outer) {
        return 0.0f;
    }
    if (cos_angle >= cos_inner) {
        return 1.0f;
    }
    const float t = (cos_angle - cos_outer) /
                    std::max(cos_inner - cos_outer, 1.0e-6f);
    return t * t * (3.0f - 2.0f * t);
}

} // namespace

bool prepareLights(const TenonRenderLight* lights, uint32_t count,
                   std::vector<FrameLight>& out, std::string& error)
{
    out.clear();
    out.reserve(count);
    for (uint32_t index = 0; index < count; ++index) {
        const TenonRenderLight& source = lights[index];
        if (source.struct_size != sizeof(TenonRenderLight) ||
            !colorValid(source.color) || !std::isfinite(source.intensity) ||
            source.intensity < 0.0f || !std::isfinite(source.range) ||
            source.range < 0.0f ||
            !std::isfinite(source.angular_radius_degrees) ||
            source.angular_radius_degrees < 0.0f ||
            source.angular_radius_degrees > 10.0f ||
            (source.shadow_flags & ~TENON_RENDER_LIGHT_SHADOW_DISABLED) != 0) {
            error = "invalid render light";
            return false;
        }
        FrameLight light;
        light.type = source.type;
        light.position = source.position;
        light.color = source.color;
        light.intensity = source.intensity;
        light.range = source.range;
        light.castsShadow =
            (source.shadow_flags & TENON_RENDER_LIGHT_SHADOW_DISABLED) == 0;
        if (source.type == TENON_RENDER_LIGHT_DIRECTIONAL) {
            if (!finite(source.direction) ||
                dot(source.direction, source.direction) < 1.0e-10f) {
                error = "directional light needs a direction";
                return false;
            }
            light.direction = normalize(source.direction);
            light.angularRadius =
                source.angular_radius_degrees * 0.01745329252f;
        } else if (source.type == TENON_RENDER_LIGHT_POINT) {
            if (!finite(source.position)) {
                error = "point light needs a finite position";
                return false;
            }
        } else if (source.type == TENON_RENDER_LIGHT_SPOT) {
            if (!finite(source.position) || !finite(source.direction) ||
                dot(source.direction, source.direction) < 1.0e-10f ||
                !std::isfinite(source.inner_cone_degrees) ||
                !std::isfinite(source.outer_cone_degrees) ||
                source.inner_cone_degrees < 0.0f ||
                source.outer_cone_degrees <= source.inner_cone_degrees ||
                source.outer_cone_degrees > 90.0f) {
                error = "invalid spot light position, direction or cone";
                return false;
            }
            light.direction = normalize(source.direction);
            light.cosInner = std::cos(source.inner_cone_degrees * 0.01745329252f);
            light.cosOuter = std::cos(source.outer_cone_degrees * 0.01745329252f);
        } else {
            error = "unsupported render light type";
            return false;
        }
        out.push_back(light);
    }
    return true;
}

bool validateSky(const TenonRenderSky* sky, std::string& error)
{
    if (sky == nullptr) {
        return true;
    }
    if (sky->struct_size != sizeof(TenonRenderSky) ||
        (sky->mode != TENON_RENDER_SKY_GRADIENT &&
         sky->mode != TENON_RENDER_SKY_PHYSICAL) ||
        !colorValid(sky->zenith_color) || !colorValid(sky->horizon_color) ||
        !colorValid(sky->ground_color) || !finite(sky->sun_direction) ||
        !colorValid(sky->sun_color) || !std::isfinite(sky->sun_intensity) ||
        sky->sun_intensity < 0.0f ||
        !std::isfinite(sky->sun_angular_radius_degrees) ||
        sky->sun_angular_radius_degrees <= 0.0f ||
        sky->sun_angular_radius_degrees > 10.0f ||
        !std::isfinite(sky->horizon_exponent) ||
        sky->horizon_exponent <= 0.0f) {
        error = "invalid procedural sky";
        return false;
    }
    if (dot(sky->sun_direction, sky->sun_direction) <= 1.0e-10f) {
        error = "sky sun direction must be non-zero";
        return false;
    }
    return true;
}

Vec3 skyRadiance(const TenonRenderSky* sky, Vec3 environment, Vec3 direction)
{
    if (sky == nullptr) {
        return environment;
    }
    if (sky->mode == TENON_RENDER_SKY_PHYSICAL) {
        return physicalSkyRadiance(*sky, direction);
    }
    const Vec3 dir = normalize(direction);
    const float height = std::clamp(dir.y, -1.0f, 1.0f);
    const float exponent = sky->horizon_exponent;
    Vec3 color;
    if (height >= 0.0f) {
        const float t = std::pow(height, exponent);
        color = add(multiply(sky->horizon_color, 1.0f - t),
                    multiply(sky->zenith_color, t));
    } else {
        const float t = std::pow(-height, exponent);
        color = add(multiply(sky->horizon_color, 1.0f - t),
                    multiply(sky->ground_color, t));
    }
    const Vec3 sun = normalize(sky->sun_direction);
    const float cos_angle = dot(dir, sun);
    const float cos_radius = std::cos(
        sky->sun_angular_radius_degrees * 0.01745329252f);
    if (cos_angle >= cos_radius) {
        color = add(color, multiply(sky->sun_color, sky->sun_intensity));
    } else {
        const float glow = std::pow(std::max(cos_angle, 0.0f), 12.0f);
        color = add(color, multiply(sky->sun_color,
                                    glow * sky->sun_intensity * 0.02f));
    }
    return color;
}

bool sampleLight(const FrameLight& light, Vec3 position, Vec3& direction,
                 Vec3& radiance, float& distance, Rng& rng)
{
    if (light.intensity <= 0.0f) {
        return false;
    }
    if (light.type == TENON_RENDER_LIGHT_DIRECTIONAL) {
        direction = multiply(light.direction, -1.0f);
        if (light.angularRadius > 0.0f) {
            Vec3 tangent;
            Vec3 bitangent;
            orthonormalBasis(direction, tangent, bitangent);
            const float cos_max = std::cos(light.angularRadius);
            const float u1 = rng.nextFloat();
            const float u2 = rng.nextFloat();
            const float cos_theta = 1.0f - u1 * (1.0f - cos_max);
            const float sin_theta =
                std::sqrt(std::max(0.0f, 1.0f - cos_theta * cos_theta));
            const float phi = 6.28318530718f * u2;
            direction = normalize(
                add(multiply(direction, cos_theta),
                    add(multiply(tangent, sin_theta * std::cos(phi)),
                        multiply(bitangent, sin_theta * std::sin(phi)))));
        }
        radiance = multiply(light.color, light.intensity);
        distance = std::numeric_limits<float>::infinity();
        return true;
    }
    const Vec3 delta = subtract(light.position, position);
    const float distance_squared = dot(delta, delta);
    if (!(distance_squared > 1.0e-12f)) {
        return false;
    }
    distance = std::sqrt(distance_squared);
    if (light.range > 0.0f && distance >= light.range) {
        return false;
    }
    direction = multiply(delta, 1.0f / distance);
    float attenuation = 1.0f / distance_squared;
    attenuation *= rangeAttenuation(distance, light.range);
    if (light.type == TENON_RENDER_LIGHT_SPOT) {
        const float cos_angle = dot(light.direction, multiply(direction, -1.0f));
        attenuation *= spotAttenuation(cos_angle, light.cosInner,
                                       light.cosOuter);
    }
    if (attenuation <= 0.0f) {
        return false;
    }
    radiance = multiply(light.color, light.intensity * attenuation);
    return dot(radiance, radiance) > 0.0f;
}

} // namespace tenon::render
