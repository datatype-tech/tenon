#include "mortis/MortisTracer.h"

#include "render/VulkanContext.h"

namespace tenon::mortis {

bool MortisTracer::readPixels(VulkanContext& context, void* pixels,
                              size_t pixel_bytes, uint32_t* out_width,
                              uint32_t* out_height, std::string& error)
{
    return target_.readPixels(context, pixels, pixel_bytes, out_width,
                              out_height, error);
}

} // namespace tenon::mortis
