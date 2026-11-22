#include "render/RenderImageResolve.h"

#include <algorithm>
#include <cmath>

#include "render/RenderObjects.h"

namespace tenon::render {
namespace {

void resolvePlane(const std::vector<float>& source, TenonRenderExtent source_extent,
                  TenonRenderExtent output_extent, uint32_t channels,
                  bool normalize_normals, std::vector<float>& output)
{
    output.assign(static_cast<size_t>(output_extent.width) *
                      output_extent.height * channels,
                  0.0f);
    if (source.empty() || channels == 0) {
        return;
    }
    const float scale_x =
        static_cast<float>(source_extent.width) / output_extent.width;
    const float scale_y =
        static_cast<float>(source_extent.height) / output_extent.height;
    for (uint32_t y = 0; y < output_extent.height; ++y) {
        const uint32_t y0 = std::min(
            source_extent.height - 1u,
            static_cast<uint32_t>(std::floor(y * scale_y)));
        const uint32_t y1 = std::min(
            source_extent.height,
            std::max(y0 + 1u,
                     static_cast<uint32_t>(std::ceil((y + 1) * scale_y))));
        for (uint32_t x = 0; x < output_extent.width; ++x) {
            const uint32_t x0 = std::min(
                source_extent.width - 1u,
                static_cast<uint32_t>(std::floor(x * scale_x)));
            const uint32_t x1 = std::min(
                source_extent.width,
                std::max(x0 + 1u,
                         static_cast<uint32_t>(std::ceil((x + 1) * scale_x))));
            float sum[4] = {0.0f, 0.0f, 0.0f, 0.0f};
            uint32_t samples = 0;
            for (uint32_t sy = y0; sy < y1; ++sy) {
                for (uint32_t sx = x0; sx < x1; ++sx) {
                    const size_t offset =
                        (static_cast<size_t>(sy) * source_extent.width + sx) *
                        channels;
                    for (uint32_t channel = 0; channel < channels; ++channel) {
                        sum[channel] += source[offset + channel];
                    }
                    ++samples;
                }
            }
            const size_t output_offset =
                (static_cast<size_t>(y) * output_extent.width + x) * channels;
            const float inverse = samples == 0 ? 0.0f : 1.0f / samples;
            for (uint32_t channel = 0; channel < channels; ++channel) {
                output[output_offset + channel] = sum[channel] * inverse;
            }
            if (normalize_normals && channels >= 3) {
                const float nx = output[output_offset];
                const float ny = output[output_offset + 1];
                const float nz = output[output_offset + 2];
                const float length = std::sqrt(nx * nx + ny * ny + nz * nz);
                if (length > 1.0e-12f) {
                    output[output_offset] = nx / length;
                    output[output_offset + 1] = ny / length;
                    output[output_offset + 2] = nz / length;
                }
            }
        }
    }
}

} // namespace

void resolveRadiance(const std::vector<float>& radiance,
                     TenonRenderExtent source_extent,
                     TenonRenderExtent output_extent,
                     std::vector<float>& output)
{
    resolvePlane(radiance, source_extent, output_extent, 4, false, output);
}

void resolveFrame(const FrameData& frame, const std::vector<float>& radiance,
                  const FrameAovs& aovs, TenonRenderImage& image)
{
    resolveRadiance(radiance, frame.extent, frame.outputExtent,
                    image.radiance);
    if (!aovs.depth.empty()) {
        resolvePlane(aovs.depth, frame.extent, frame.outputExtent, 1, false,
                     image.aovDepth);
    }
    if (!aovs.motion.empty()) {
        resolvePlane(aovs.motion, frame.extent, frame.outputExtent, 2, false,
                     image.aovMotion);
    }
    if (!aovs.normals.empty()) {
        resolvePlane(aovs.normals, frame.extent, frame.outputExtent, 3, true,
                     image.aovNormals);
    }
    if (!aovs.albedo.empty()) {
        resolvePlane(aovs.albedo, frame.extent, frame.outputExtent, 4, false,
                     image.aovAlbedo);
    }
    if (!aovs.roughness.empty()) {
        resolvePlane(aovs.roughness, frame.extent, frame.outputExtent, 1, false,
                     image.aovRoughness);
    }
    if (!aovs.specular_distance.empty()) {
        resolvePlane(aovs.specular_distance, frame.extent, frame.outputExtent,
                     1, false, image.aovSpecularDistance);
    }
}

} // namespace tenon::render
