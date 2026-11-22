#pragma once

#include <vector>

#include "render/RenderFrameData.h"

struct TenonRenderImage;

namespace tenon::render {

void resolveFrame(const FrameData& frame, const std::vector<float>& radiance,
                  const FrameAovs& aovs, TenonRenderImage& image);
void resolveRadiance(const std::vector<float>& radiance,
                     TenonRenderExtent source_extent,
                     TenonRenderExtent output_extent,
                     std::vector<float>& output);

} // namespace tenon::render
