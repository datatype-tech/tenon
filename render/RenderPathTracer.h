#pragma once

#include <cstdint>

#include "render/RenderCpuBvh.h"
#include "render/RenderFrameData.h"
#include "render/RenderSampling.h"

namespace tenon::render {

Vec3 tracePath(const FrameData& frame, const CpuTriangleBvh& bvh,
               const CpuRay& primary, Rng& rng, uint32_t pixel_x,
               uint32_t pixel_y, FrameAovs& aovs, bool write_aov);

} // namespace tenon::render
