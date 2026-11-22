#include "render/RenderDenoiser.h"

#include <OpenImageDenoise/oidn.h>

#include <cstddef>
#include <vector>

namespace tenon::render {
namespace {

bool deviceError(OIDNDevice device, const char* fallback, std::string& error)
{
    const char* message = nullptr;
    const OIDNError code = oidnGetDeviceError(device, &message);
    if (code == OIDN_ERROR_NONE) {
        return false;
    }
    error = message != nullptr ? message : fallback;
    return true;
}

void fillColor(const std::vector<float>& rgba, std::vector<float>& rgb)
{
    rgb.resize(rgba.size() / 4u * 3u);
    for (size_t pixel = 0; pixel < rgba.size() / 4u; ++pixel) {
        rgb[pixel * 3u] = rgba[pixel * 4u];
        rgb[pixel * 3u + 1u] = rgba[pixel * 4u + 1u];
        rgb[pixel * 3u + 2u] = rgba[pixel * 4u + 2u];
    }
}

} // namespace

bool denoiseFrame(const FrameData& frame, std::vector<float>& radiance,
                  const FrameAovs& aovs, std::string& error)
{
    const size_t pixel_count = static_cast<size_t>(frame.extent.width) *
                               frame.extent.height;
    if (pixel_count == 0 || radiance.size() != pixel_count * 4u ||
        aovs.normals.size() != pixel_count * 3u ||
        aovs.albedo.size() != pixel_count * 4u) {
        error = "denoiser needs color, normal and albedo buffers";
        return false;
    }
    std::vector<float> color;
    std::vector<float> albedo;
    fillColor(radiance, color);
    fillColor(aovs.albedo, albedo);
    std::vector<float> output(pixel_count * 3u, 0.0f);

    OIDNDevice device = oidnNewDevice(OIDN_DEVICE_TYPE_CPU);
    if (device == nullptr) {
        error = "OIDN could not create a CPU device";
        return false;
    }
    oidnCommitDevice(device);
    if (deviceError(device, "OIDN device setup failed", error)) {
        oidnReleaseDevice(device);
        return false;
    }
    OIDNFilter filter = oidnNewFilter(device, "RT");
    if (filter == nullptr) {
        error = "OIDN could not create the RT filter";
        oidnReleaseDevice(device);
        return false;
    }
    const size_t width = frame.extent.width;
    const size_t height = frame.extent.height;
    oidnSetSharedFilterImage(filter, "color", color.data(), OIDN_FORMAT_FLOAT3,
                             width, height, 0, 0, 0);
    oidnSetSharedFilterImage(filter, "normal",
                             const_cast<float*>(aovs.normals.data()),
                             OIDN_FORMAT_FLOAT3, width, height, 0, 0, 0);
    oidnSetSharedFilterImage(filter, "albedo", albedo.data(),
                             OIDN_FORMAT_FLOAT3,
                             width, height, 0, 0, 0);
    oidnSetSharedFilterImage(filter, "output", output.data(), OIDN_FORMAT_FLOAT3,
                             width, height, 0, 0, 0);
    oidnSetFilterBool(filter, "hdr", true);
    oidnCommitFilter(filter);
    if (deviceError(device, "OIDN filter setup failed", error)) {
        oidnReleaseFilter(filter);
        oidnReleaseDevice(device);
        return false;
    }
    oidnExecuteFilter(filter);
    if (deviceError(device, "OIDN denoising failed", error)) {
        oidnReleaseFilter(filter);
        oidnReleaseDevice(device);
        return false;
    }
    for (size_t pixel = 0; pixel < pixel_count; ++pixel) {
        radiance[pixel * 4u] = output[pixel * 3u];
        radiance[pixel * 4u + 1u] = output[pixel * 3u + 1u];
        radiance[pixel * 4u + 2u] = output[pixel * 3u + 2u];
        radiance[pixel * 4u + 3u] = 1.0f;
    }
    oidnReleaseFilter(filter);
    oidnReleaseDevice(device);
    return true;
}

} // namespace tenon::render
