#include "render/RenderFrameData.h"

#include <algorithm>
#include <cmath>
#include <exception>
#include <limits>
#include <vector>

#include "core/JobSystem.h"
#include "render/RenderCameraLens.h"
#include "render/RenderCpuBvh.h"
#include "render/RenderPathTracer.h"

namespace tenon::render {
namespace {

bool validFrame(const FrameData& frame, std::string& error)
{
    const uint64_t pixel_count = static_cast<uint64_t>(frame.extent.width) *
                                 static_cast<uint64_t>(frame.extent.height);
    if (frame.extent.width == 0 || frame.extent.height == 0 ||
        pixel_count > std::numeric_limits<size_t>::max() / (4u * sizeof(float)) ||
        frame.samples == 0 || frame.maxPathDepth == 0) {
        error = "invalid CPU render extent, sample or depth count";
        return false;
    }
    if (!finite(frame.environment) || frame.environment.x < 0.0f ||
        frame.environment.y < 0.0f || frame.environment.z < 0.0f ||
        !finite(frame.camera.origin) || !finite(frame.camera.topLeft) ||
        !finite(frame.camera.horizontal) || !finite(frame.camera.vertical) ||
        !std::isfinite(frame.camera.nearDistance) ||
        !std::isfinite(frame.camera.farDistance) ||
        frame.camera.nearDistance < 0.0f ||
        frame.camera.farDistance <= frame.camera.nearDistance) {
        error = "invalid CPU render camera or environment";
        return false;
    }
    const Vec3 forward = frame.camera.orthographic
        ? cross(frame.camera.horizontal, frame.camera.vertical)
        : frame.camera.topLeft;
    const float forward_length = dot(forward, forward);
    if (!std::isfinite(forward_length) || forward_length < 1.0e-20f) {
        error = "degenerate CPU camera basis";
        return false;
    }
    for (const FrameTriangle& triangle : frame.triangles) {
        if (!finite(triangle.a) || !finite(triangle.b) || !finite(triangle.c) ||
            !finite(triangle.normal) || !finite(triangle.color) ||
            triangle.color.x < 0.0f || triangle.color.x > 1.0f ||
            triangle.color.y < 0.0f || triangle.color.y > 1.0f ||
            triangle.color.z < 0.0f || triangle.color.z > 1.0f) {
            error = "CPU render geometry contains non-finite values";
            return false;
        }
    }
    return true;
}

void allocateAovs(const FrameData& frame, FrameAovs& aovs)
{
    const size_t count = static_cast<size_t>(frame.extent.width) *
                         frame.extent.height;
    if ((frame.aovFlags & TENON_RENDER_AOV_LINEAR_DEPTH) != 0) {
        aovs.depth.assign(count, 0.0f);
    }
    if ((frame.aovFlags & TENON_RENDER_AOV_MOTION_VECTORS) != 0) {
        aovs.motion.assign(count * 2u, 0.0f);
    }
    if ((frame.aovFlags & TENON_RENDER_AOV_NORMALS) != 0) {
        aovs.normals.assign(count * 3u, 0.0f);
    }
    if ((frame.aovFlags & TENON_RENDER_AOV_ALBEDO) != 0) {
        aovs.albedo.assign(count * 4u, 0.0f);
    }
    if ((frame.aovFlags & TENON_RENDER_AOV_ROUGHNESS) != 0) {
        aovs.roughness.assign(count, 0.0f);
    }
    if ((frame.aovFlags & TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE) != 0) {
        aovs.specular_distance.assign(count, 0.0f);
    }
}

Vec3 primaryDirection(const FrameData& frame, float u, float v)
{
    if (frame.camera.orthographic) {
        return normalize(cross(frame.camera.horizontal, frame.camera.vertical));
    }
    return normalize(add(frame.camera.topLeft,
                         add(multiply(frame.camera.horizontal, u),
                             multiply(frame.camera.vertical, v))));
}

void renderRows(const FrameData& frame, const CpuTriangleBvh& bvh,
                uint32_t first_row, uint32_t row_step, std::vector<float>& pixels,
                FrameAovs& aovs)
{
    const uint32_t width = frame.extent.width;
    const uint32_t height = frame.extent.height;
    const float inverse_width = 1.0f / static_cast<float>(width);
    const float inverse_height = 1.0f / static_cast<float>(height);
    for (uint32_t y = first_row; y < height;) {
        for (uint32_t x = 0; x < width; ++x) {
            Vec3 accumulated{};
            const uint64_t pixel = static_cast<uint64_t>(y) * width + x;
            for (uint32_t sample = 0; sample < frame.samples; ++sample) {
                const uint64_t base = static_cast<uint64_t>(frame.seed) ^
                    (pixel * 0x9e3779b97f4a7c15ULL) ^
                    (static_cast<uint64_t>(sample) * 0xbf58476d1ce4e5b9ULL);
                Rng rng(base);
                const float jitter_x = rng.nextFloat();
                const float jitter_y = rng.nextFloat();
                const float u = (static_cast<float>(x) + jitter_x) * inverse_width;
                const float v = (static_cast<float>(y) + jitter_y) * inverse_height;
                Vec3 origin = frame.camera.origin;
                if (frame.camera.orthographic) {
                    origin = add(origin, add(frame.camera.topLeft,
                        add(multiply(frame.camera.horizontal, u),
                            multiply(frame.camera.vertical, v))));
                }
                Vec3 direction = primaryDirection(frame, u, v);
                if (frame.lens.apertureRadius > 0.0f) {
                    applyThinLens(frame.camera.origin, frame.camera.topLeft,
                                  frame.camera.horizontal, frame.camera.vertical,
                                  frame.camera.orthographic,
                                  frame.lens.apertureRadius,
                                  frame.lens.focusDistance, base, origin,
                                  direction);
                }
                CpuRay primary{origin, direction, frame.camera.nearDistance,
                               frame.camera.farDistance};
                accumulated = add(
                    accumulated,
                    tracePath(frame, bvh, primary, rng, x, y, aovs,
                              sample == 0));
            }
            const float inverse_samples =
                1.0f / static_cast<float>(frame.samples);
            Vec3 color{accumulated.x * inverse_samples,
                       accumulated.y * inverse_samples,
                       accumulated.z * inverse_samples};
            applyCameraExposure(color, frame.lens.exposureEv);
            const size_t offset = static_cast<size_t>(pixel) * 4u;
            pixels[offset] = color.x;
            pixels[offset + 1] = color.y;
            pixels[offset + 2] = color.z;
            pixels[offset + 3] = 1.0f;
        }
        if (row_step > height - 1u - y) {
            break;
        }
        y += row_step;
    }
}

} // namespace

bool renderCpu(const FrameData& frame, uint32_t workers,
               std::vector<float>& pixels, FrameAovs& aovs,
               std::string& error)
{
    try {
        if (!validFrame(frame, error)) {
            return false;
        }
        CpuTriangleBvh bvh(frame.triangles);
        if (!bvh.build()) {
            error = "CPU render geometry is too large";
            return false;
        }
        const size_t float_count = static_cast<size_t>(frame.extent.width) *
                                   frame.extent.height * 4u;
        pixels.assign(float_count, 0.0f);
        allocateAovs(frame, aovs);
        if (workers == 0) {
            workers = std::thread::hardware_concurrency();
        }
        workers = std::max(1u, std::min(workers, frame.extent.height));
        tenon::JobSystem jobs(workers);
        std::string job_error;
        if (!jobs.start(job_error)) {
            error = job_error;
            return false;
        }
        jobs.parallelFor(frame.extent.height, 1, [&](uint32_t begin,
                                                     uint32_t end) {
            for (uint32_t row = begin; row < end; ++row) {
                renderRows(frame, bvh, row, frame.extent.height, pixels,
                           aovs);
            }
        });
        jobs.stop();
        return true;
    } catch (const std::exception& exception) {
        error = exception.what();
        pixels.clear();
        return false;
    } catch (...) {
        error = "CPU render failed";
        pixels.clear();
        return false;
    }
}

} // namespace tenon::render
