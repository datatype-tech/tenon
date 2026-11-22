#pragma once

#include <string>
#include <vector>

#include "render/RenderFrameData.h"

namespace tenon::render {

/* Denoises linear HDR radiance with OIDN's RT filter. `frame` must carry
 * normal and albedo AOV data at its internal resolution. */
bool denoiseFrame(const FrameData& frame, std::vector<float>& radiance,
                  const FrameAovs& aovs, std::string& error);

} // namespace tenon::render
