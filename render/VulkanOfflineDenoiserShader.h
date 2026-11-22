#pragma once

namespace tenon::render {

/** Edge-aware spatial filter over linear radiance and the GPU G-buffer. */
inline constexpr const char* kVulkanOfflineDenoiserShader = R"(
#version 450

layout(local_size_x = 8, local_size_y = 8) in;
layout(set = 0, binding = 0, rgba32f) uniform readonly image2D tenonRadiance;
layout(set = 0, binding = 1, std430) readonly buffer TenonDenoiseAov0 {
    vec4 tenonAov0[];
};
layout(set = 0, binding = 2, std430) readonly buffer TenonDenoiseAov1 {
    vec4 tenonAov1[];
};
layout(set = 0, binding = 3, std430) readonly buffer TenonDenoiseAov2 {
    vec4 tenonAov2[];
};
layout(set = 0, binding = 4, rgba32f) uniform writeonly image2D tenonDenoised;

layout(push_constant) uniform TenonDenoise {
    uvec2 extent;
    float blend;
    uint pad;
} denoise;

void main()
{
    const ivec2 pixel = ivec2(gl_GlobalInvocationID.xy);
    if (pixel.x >= int(denoise.extent.x) ||
        pixel.y >= int(denoise.extent.y)) {
        return;
    }
    const uint index =
        uint(pixel.y) * denoise.extent.x + uint(pixel.x);
    const vec4 centerRadiance = imageLoad(tenonRadiance, pixel);
    const vec4 centerAov0 = tenonAov0[index];
    const float centerDepth = centerAov0.x;
    if (centerDepth <= 0.0) {
        imageStore(tenonDenoised, pixel, centerRadiance);
        return;
    }
    const vec3 centerNormal = normalize(tenonAov1[index].xyz);
    const vec3 centerAlbedo = tenonAov2[index].rgb;
    const float centerLuminance =
        dot(centerRadiance.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 sum = vec3(0.0);
    float weightSum = 0.0;
    for (int dy = -2; dy <= 2; ++dy) {
        for (int dx = -2; dx <= 2; ++dx) {
            if (dx == 0 && dy == 0) {
                continue;
            }
            const ivec2 sample_pixel =
                clamp(pixel + ivec2(dx, dy), ivec2(0),
                      ivec2(denoise.extent) - ivec2(1));
            const uint sample_index = uint(sample_pixel.y) *
                                          denoise.extent.x +
                                      uint(sample_pixel.x);
            const float sampleDepth = tenonAov0[sample_index].x;
            if (sampleDepth <= 0.0) {
                continue;
            }
            const vec3 sampleNormal =
                normalize(tenonAov1[sample_index].xyz);
            const float normalDot =
                clamp(dot(centerNormal, sampleNormal), 0.0, 1.0);
            if (normalDot < 0.82) {
                continue;
            }
            const float depthTolerance =
                max(0.02, centerDepth * 0.035);
            if (abs(sampleDepth - centerDepth) > depthTolerance) {
                continue;
            }
            const vec3 albedoDelta =
                tenonAov2[sample_index].rgb - centerAlbedo;
            const float albedoDistance =
                dot(albedoDelta, albedoDelta);
            if (albedoDistance > 0.08) {
                continue;
            }
            const float spatial =
                exp(-float(dx * dx + dy * dy) * 0.35);
            const float weight =
                spatial * pow(normalDot, 24.0) *
                exp(-albedoDistance * 18.0);
            if (weight <= 0.0) {
                continue;
            }
            vec3 sampleRadiance =
                imageLoad(tenonRadiance, sample_pixel).rgb;
            const float sampleLuminance =
                dot(sampleRadiance, vec3(0.2126, 0.7152, 0.0722));
            const float sampleLimit = centerLuminance * 2.5 + 0.1;
            if (sampleLuminance > sampleLimit) {
                sampleRadiance *= sampleLimit / sampleLuminance;
            }
            sum += sampleRadiance * weight;
            weightSum += weight;
        }
    }
    if (weightSum <= 0.0) {
        imageStore(tenonDenoised, pixel, centerRadiance);
        return;
    }
    const vec3 filtered = sum / weightSum;
    const float filteredLuminance =
        dot(filtered, vec3(0.2126, 0.7152, 0.0722));
    const float centerLimit = filteredLuminance * 1.8 + 0.1;
    vec3 centerColor = centerRadiance.rgb;
    if (centerLuminance > centerLimit) {
        centerColor = filtered;
    }
    const vec3 result =
        mix(centerColor, filtered, clamp(denoise.blend, 0.0, 1.0));
    imageStore(tenonDenoised, pixel, vec4(result, centerRadiance.a));
}
)";

} // namespace tenon::render
