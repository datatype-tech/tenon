#include "render/RenderObjects.h"

#include <cstring>
#include <limits>
#include <memory>
#include <new>
#include <string>

#include "core/ErrorState.h"
#include "render/RenderImageColor.h"

namespace {

bool validAovFlags(uint32_t flags)
{
    constexpr uint32_t kAll =
        TENON_RENDER_AOV_LINEAR_DEPTH | TENON_RENDER_AOV_MOTION_VECTORS |
        TENON_RENDER_AOV_NORMALS | TENON_RENDER_AOV_ALBEDO |
        TENON_RENDER_AOV_ROUGHNESS | TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE;
    return (flags & ~kAll) == 0;
}

bool pixelCount(TenonRenderExtent extent, uint32_t channels, size_t& count)
{
    if (extent.width == 0 || extent.height == 0) {
        return false;
    }
    const uint64_t pixels = static_cast<uint64_t>(extent.width) *
                            static_cast<uint64_t>(extent.height);
    if (pixels > std::numeric_limits<size_t>::max() /
                     (channels * sizeof(float))) {
        return false;
    }
    count = static_cast<size_t>(pixels) * channels;
    return true;
}

bool validateImageDesc(const TenonRenderImageDesc* desc, TenonResult& result,
                       const char*& error)
{
    if (desc == nullptr || desc->struct_size != sizeof(TenonRenderImageDesc)) {
        result = TENON_ERROR_INVALID_ARGUMENT;
        error = "invalid render image descriptor";
        return false;
    }
    const bool output_zero = desc->output_extent.width == 0 &&
                             desc->output_extent.height == 0;
    const bool output_partial = (desc->output_extent.width == 0) !=
                                (desc->output_extent.height == 0);
    if (output_partial) {
        result = TENON_ERROR_INVALID_ARGUMENT;
        error = "output extent must be fully specified or zero";
        return false;
    }
    if (desc->format != TENON_RENDER_IMAGE_RGBA8_UNORM &&
        desc->format != TENON_RENDER_IMAGE_RGBA32_FLOAT) {
        result = TENON_ERROR_UNSUPPORTED;
        error = "unsupported render image format";
        return false;
    }
    if (desc->samples_per_pixel == 0 || desc->samples_per_pixel > 4096) {
        result = TENON_ERROR_INVALID_ARGUMENT;
        error = "render image sample count is outside the supported range";
        return false;
    }
    if (!validAovFlags(desc->aov_flags)) {
        result = TENON_ERROR_UNSUPPORTED;
        error = "unsupported render image AOV flags";
        return false;
    }
    size_t ignored = 0;
    const TenonRenderExtent output =
        output_zero ? desc->extent : desc->output_extent;
    if (!pixelCount(desc->extent, 4, ignored) ||
        !pixelCount(output, 4, ignored)) {
        result = TENON_ERROR_INVALID_ARGUMENT;
        error = "invalid or overflowing render image extent";
        return false;
    }
    result = TENON_OK;
    error = "";
    return true;
}

void setError(const char* message) noexcept
{
    tenon::set_last_error(message);
}

void allocateAovs(TenonRenderImage& image)
{
    const TenonRenderExtent extent = image.desc.output_extent;
    size_t count = 0;
    if ((image.desc.aov_flags & TENON_RENDER_AOV_LINEAR_DEPTH) != 0) {
        pixelCount(extent, 1, count);
        image.aovDepth.assign(count, 0.0f);
    }
    if ((image.desc.aov_flags & TENON_RENDER_AOV_MOTION_VECTORS) != 0) {
        pixelCount(extent, 2, count);
        image.aovMotion.assign(count, 0.0f);
    }
    if ((image.desc.aov_flags & TENON_RENDER_AOV_NORMALS) != 0) {
        pixelCount(extent, 3, count);
        image.aovNormals.assign(count, 0.0f);
    }
    if ((image.desc.aov_flags & TENON_RENDER_AOV_ALBEDO) != 0) {
        pixelCount(extent, 4, count);
        image.aovAlbedo.assign(count, 0.0f);
    }
    if ((image.desc.aov_flags & TENON_RENDER_AOV_ROUGHNESS) != 0) {
        pixelCount(extent, 1, count);
        image.aovRoughness.assign(count, 0.0f);
    }
    if ((image.desc.aov_flags & TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE) != 0) {
        pixelCount(extent, 1, count);
        image.aovSpecularDistance.assign(count, 0.0f);
    }
}

const std::vector<float>* aovPlane(const TenonRenderImage& image,
                                   uint32_t flag, uint32_t& channels)
{
    switch (flag) {
    case TENON_RENDER_AOV_LINEAR_DEPTH:
        channels = 1;
        return &image.aovDepth;
    case TENON_RENDER_AOV_MOTION_VECTORS:
        channels = 2;
        return &image.aovMotion;
    case TENON_RENDER_AOV_NORMALS:
        channels = 3;
        return &image.aovNormals;
    case TENON_RENDER_AOV_ALBEDO:
        channels = 4;
        return &image.aovAlbedo;
    case TENON_RENDER_AOV_ROUGHNESS:
        channels = 1;
        return &image.aovRoughness;
    case TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE:
        channels = 1;
        return &image.aovSpecularDistance;
    default:
        channels = 0;
        return nullptr;
    }
}

} // namespace

extern "C" TenonRenderImage* tenon_render_image_create(
    const TenonRenderImageDesc* desc)
{
    TenonResult result = TENON_OK;
    const char* error = nullptr;
    if (!validateImageDesc(desc, result, error)) {
        setError(error);
        return nullptr;
    }
    try {
        std::unique_ptr<TenonRenderImage> image(
            new (std::nothrow) TenonRenderImage);
        if (!image) {
            setError("out of memory creating render image");
            return nullptr;
        }
        image->desc = *desc;
        if (image->desc.output_extent.width == 0) {
            image->desc.output_extent = image->desc.extent;
        }
        size_t count = 0;
        pixelCount(image->desc.output_extent, 4, count);
        image->radiance.assign(count, 0.0f);
        allocateAovs(*image);
        image->exposureEv = 0.0f;
        image->rendered = false;
        return image.release();
    } catch (const std::bad_alloc&) {
        setError("out of memory creating render image");
    } catch (...) {
        setError("failed to create render image");
    }
    return nullptr;
}

extern "C" void tenon_render_image_destroy(TenonRenderImage* image)
{
    delete image;
}

extern "C" TenonResult tenon_render_image_get_desc(
    const TenonRenderImage* image, TenonRenderImageDesc* out_desc)
{
    if (image == nullptr || out_desc == nullptr ||
        out_desc->struct_size != sizeof(TenonRenderImageDesc)) {
        setError("invalid render image descriptor output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    *out_desc = image->desc;
    return TENON_OK;
}

extern "C" TenonResult tenon_render_image_get_pixels(
    const TenonRenderImage* image, void* pixels, size_t pixel_bytes)
{
    if (image == nullptr || pixels == nullptr) {
        setError("null render image or pixel output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (!image->rendered) {
        setError("render image has not been rendered");
        return TENON_ERROR_NOT_INITIALIZED;
    }
    const size_t count = image->radiance.size();
    if (count % 4u != 0) {
        setError("render image storage is malformed");
        return TENON_ERROR_INTERNAL;
    }
    if (image->desc.format == TENON_RENDER_IMAGE_RGBA32_FLOAT) {
        if (count > std::numeric_limits<size_t>::max() / sizeof(float) ||
            pixel_bytes < count * sizeof(float)) {
            setError("float pixel output buffer is too small");
            return TENON_ERROR_INVALID_ARGUMENT;
        }
        std::memcpy(pixels, image->radiance.data(), count * sizeof(float));
        return TENON_OK;
    }
    if (image->desc.format != TENON_RENDER_IMAGE_RGBA8_UNORM) {
        setError("unsupported render image format");
        return TENON_ERROR_UNSUPPORTED;
    }
    if (pixel_bytes < count) {
        setError("RGBA8 pixel output buffer is too small");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        tenon::render::convertToRgba8(
            image->radiance.data(), count / 4u,
            TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL, image->exposureEv,
            static_cast<unsigned char*>(pixels));
        return TENON_OK;
    } catch (...) {
        setError("failed to convert render image pixels");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_image_get_aov(
    const TenonRenderImage* image, uint32_t aov_flag,
    TenonRenderAovView* out_view)
{
    if (image == nullptr || out_view == nullptr ||
        out_view->struct_size != sizeof(TenonRenderAovView)) {
        setError("invalid render image AOV output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (!image->rendered) {
        setError("render image has not been rendered");
        return TENON_ERROR_NOT_INITIALIZED;
    }
    if ((image->desc.aov_flags & aov_flag) == 0 ||
        (aov_flag & (aov_flag - 1u)) != 0) {
        setError("requested AOV was not rendered");
        return TENON_ERROR_UNSUPPORTED;
    }
    uint32_t channels = 0;
    const std::vector<float>* plane = aovPlane(*image, aov_flag, channels);
    if (plane == nullptr || channels == 0) {
        setError("unknown render image AOV");
        return TENON_ERROR_UNSUPPORTED;
    }
    out_view->flags = aov_flag;
    out_view->extent = image->desc.output_extent;
    out_view->channel_count = channels;
    out_view->pixels = plane->empty() ? nullptr : plane->data();
    return plane->empty() ? TENON_ERROR_INTERNAL : TENON_OK;
}
