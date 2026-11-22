#pragma once

namespace tenon::mortis {

inline constexpr const char* kMortisPresentVertexShader = R"(
#version 450

void main()
{
    const vec2 corner = vec2(float((gl_VertexIndex << 1) & 2),
                             float(gl_VertexIndex & 2));
    gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
)";

inline constexpr const char* kMortisPresentFragmentShader = R"(
#version 450

layout(set = 0, binding = 0) uniform sampler2D tenonRadiance;

layout(push_constant) uniform TenonPresent {
    vec2 extent;
    float exposure;
    float encodeSrgb;
} present;

layout(location = 0) out vec4 tenonColor;

vec3 pbrNeutral(vec3 color)
{
    color = max(color, vec3(0.0));
    const float startCompression = 0.80 - 0.04;
    const float desaturation = 0.15;
    const float minimum = min(color.r, min(color.g, color.b));
    const float offset = minimum < 0.08
                             ? minimum - 6.25 * minimum * minimum
                             : 0.04;
    color = max(color - offset, vec3(0.0));
    const float peak = max(color.r, max(color.g, color.b));
    if (peak < startCompression) {
        return color;
    }
    const float distance = 1.0 - startCompression;
    const float newPeak =
        1.0 - distance * distance / (peak + distance - startCompression);
    color *= newPeak / max(peak, 1.0e-20);
    const float blend = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
    return mix(color, vec3(newPeak), blend);
}

vec3 encodeSrgb(vec3 value)
{
    const vec3 low = value * 12.92;
    const vec3 high = 1.055 * pow(max(value, vec3(0.0)), vec3(1.0 / 2.4)) -
                      0.055;
    return mix(low, high, greaterThan(value, vec3(0.0031308)));
}

void main()
{
    const vec2 uv = gl_FragCoord.xy / present.extent;
    vec3 radiance = texture(tenonRadiance, uv).rgb;
    radiance *= exp2(present.exposure);
    vec3 mapped = pbrNeutral(radiance);
    if (present.encodeSrgb > 0.5) {
        mapped = encodeSrgb(mapped);
    }
    tenonColor = vec4(mapped, 1.0);
}
)";

} // namespace tenon::mortis
