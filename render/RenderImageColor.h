#pragma once

#include <algorithm>
#include <cmath>

#include "tenon/render/RenderImage.h"

namespace tenon::render {

inline float toneMapChannel(float value, TenonRenderToneMapper mapper,
                            float exposure_ev)
{
    if (!(value > 0.0f)) {
        return 0.0f;
    }
    if (!std::isfinite(value)) {
        return 1.0f;
    }
    const float exposure = std::exp2(std::clamp(exposure_ev, -128.0f, 128.0f));
    value *= exposure;
    if (!std::isfinite(value)) {
        return 1.0f;
    }
    switch (mapper) {
    case TENON_RENDER_TONE_MAPPER_REINHARD:
        return value > 1.0e20f ? 1.0f : value / (1.0f + value);
    case TENON_RENDER_TONE_MAPPER_NONE:
        return std::clamp(value, 0.0f, 1.0f);
    case TENON_RENDER_TONE_MAPPER_ACES_FITTED:
        value = std::min(value, 1.0e10f);
        return std::clamp((value * (2.51f * value + 0.03f)) /
                          (value * (2.43f * value + 0.59f) + 0.14f),
                          0.0f, 1.0f);
    default:
        return 0.0f;
    }
}

inline unsigned char encodeSrgb(float value)
{
    if (!std::isfinite(value)) {
        value = 0.0f;
    }
    const float linear = std::max(value, 0.0f);
    const float srgb = linear <= 0.0031308f
        ? 12.92f * linear
        : 1.055f * std::pow(linear, 1.0f / 2.4f) - 0.055f;
    return static_cast<unsigned char>(std::lround(
        std::clamp(srgb, 0.0f, 1.0f) * 255.0f));
}

inline unsigned char encodeAlpha(float value)
{
    if (!std::isfinite(value)) {
        value = 0.0f;
    }
    return static_cast<unsigned char>(std::lround(
        std::clamp(value, 0.0f, 1.0f) * 255.0f));
}

inline void neutralToneMap(float& red, float& green, float& blue,
                           float exposure_ev)
{
    const float exposure = std::exp2(std::clamp(exposure_ev, -128.0f, 128.0f));
    red = std::isfinite(red) ? std::max(red * exposure, 0.0f) : 1.0f;
    green = std::isfinite(green) ? std::max(green * exposure, 0.0f) : 1.0f;
    blue = std::isfinite(blue) ? std::max(blue * exposure, 0.0f) : 1.0f;
    constexpr float start_compression = 0.80f - 0.04f;
    constexpr float desaturation = 0.15f;
    const float minimum = std::min({red, green, blue});
    const float offset = minimum < 0.08f
                             ? minimum - 6.25f * minimum * minimum
                             : 0.04f;
    red = std::max(red - offset, 0.0f);
    green = std::max(green - offset, 0.0f);
    blue = std::max(blue - offset, 0.0f);
    const float peak = std::max({red, green, blue});
    if (peak < start_compression) {
        return;
    }
    constexpr float distance = 1.0f - start_compression;
    const float new_peak =
        1.0f - distance * distance /
                   (peak + distance - start_compression);
    const float scale = peak > 1.0e-20f ? new_peak / peak : 0.0f;
    red *= scale;
    green *= scale;
    blue *= scale;
    const float blend =
        1.0f - 1.0f / (desaturation * (peak - new_peak) + 1.0f);
    red = red + (new_peak - red) * blend;
    green = green + (new_peak - green) * blend;
    blue = blue + (new_peak - blue) * blend;
}

inline void convertToRgba8(const float* input, size_t pixel_count,
                           TenonRenderToneMapper mapper, float exposure_ev,
                           unsigned char* output)
{
    if (mapper == TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL) {
        for (size_t pixel = 0; pixel < pixel_count; ++pixel) {
            const size_t source = pixel * 4u;
            float red = input[source];
            float green = input[source + 1];
            float blue = input[source + 2];
            neutralToneMap(red, green, blue, exposure_ev);
            output[source] = encodeSrgb(red);
            output[source + 1] = encodeSrgb(green);
            output[source + 2] = encodeSrgb(blue);
            output[source + 3] = 255u;
        }
        return;
    }
    for (size_t pixel = 0; pixel < pixel_count; ++pixel) {
        const size_t source = pixel * 4u;
        output[source] = encodeSrgb(toneMapChannel(input[source], mapper,
                                                   exposure_ev));
        output[source + 1] = encodeSrgb(toneMapChannel(input[source + 1], mapper,
                                                       exposure_ev));
        output[source + 2] = encodeSrgb(toneMapChannel(input[source + 2], mapper,
                                                       exposure_ev));
        output[source + 3] = 255u;
    }
}

} // namespace tenon::render
