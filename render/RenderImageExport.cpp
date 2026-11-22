#include "render/RenderObjects.h"

#include <climits>
#include <cmath>
#include <limits>
#include <string>
#include <vector>

#include "core/ErrorState.h"
#include "render/RenderImageColor.h"
#include "render/RenderImageFile.h"

namespace {

bool validImage(const TenonRenderImage* image)
{
    if (image == nullptr || !image->rendered || image->radiance.empty() ||
        image->radiance.size() % 4u != 0) {
        tenon::set_last_error("invalid or empty render image");
        return false;
    }
    const uint64_t pixel_count =
        static_cast<uint64_t>(image->desc.output_extent.width) *
        image->desc.output_extent.height;
    if (pixel_count == 0 ||
        pixel_count > std::numeric_limits<size_t>::max() / 4u ||
        image->radiance.size() != static_cast<size_t>(pixel_count) * 4u) {
        tenon::set_last_error("render image dimensions do not match storage");
        return false;
    }
    if (image->desc.output_extent.width > static_cast<uint32_t>(INT_MAX / 4) ||
        image->desc.output_extent.height > static_cast<uint32_t>(INT_MAX)) {
        tenon::set_last_error("PNG dimensions exceed encoder limits");
        return false;
    }
    return true;
}

bool validExportDesc(const TenonRenderImageExportDesc* desc)
{
    if (desc == nullptr || desc->struct_size != sizeof(*desc) ||
        desc->path == nullptr || desc->path[0] == '\0' ||
        desc->compression_level < 0 || desc->compression_level > 9 ||
        (desc->overwrite != 0 && desc->overwrite != 1) ||
        !std::isfinite(desc->exposure_ev) ||
        (desc->tone_mapper != TENON_RENDER_TONE_MAPPER_ACES_FITTED &&
         desc->tone_mapper != TENON_RENDER_TONE_MAPPER_REINHARD &&
         desc->tone_mapper != TENON_RENDER_TONE_MAPPER_NONE &&
         desc->tone_mapper != TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL)) {
        tenon::set_last_error("invalid render image export descriptor");
        return false;
    }
    return true;
}

} // namespace

extern "C" TenonResult tenon_render_image_export(
    const TenonRenderImage* image, const TenonRenderImageExportDesc* desc)
{
    try {
        if (!validExportDesc(desc)) {
            return TENON_ERROR_INVALID_ARGUMENT;
        }
        if (!validImage(image)) {
            return TENON_ERROR_INVALID_ARGUMENT;
        }
        std::vector<unsigned char> rgba(image->radiance.size());
        tenon::render::convertToRgba8(
            image->radiance.data(), image->radiance.size() / 4u,
            desc->tone_mapper, desc->exposure_ev, rgba.data());

        std::string error;
        tenon::render::AtomicPngFile output;
        if (!output.open(desc->path, error) ||
            !output.write(rgba.data(),
                          static_cast<int>(image->desc.output_extent.width),
                          static_cast<int>(image->desc.output_extent.height),
                          static_cast<int>(image->desc.output_extent.width * 4u),
                          desc->compression_level, error) ||
            !output.commit(desc->overwrite != 0, error)) {
            tenon::set_last_error(error.c_str());
            return TENON_ERROR_INTERNAL;
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory exporting PNG");
    } catch (const std::exception& exception) {
        tenon::set_last_error(exception.what());
    } catch (...) {
        tenon::set_last_error("unexpected PNG export failure");
    }
    return TENON_ERROR_INTERNAL;
}
