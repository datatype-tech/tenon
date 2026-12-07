#pragma once

#include "render/RenderMath.h"
#include "tenon/render/RenderSky.h"

namespace tenon::render {

/* Single-scattering Rayleigh, Mie and ozone. The solar disk is the
 * transmitted sun only; callers must not add the gradient disk as well. */
Vec3 physicalSkyRadiance(const TenonRenderSky& sky, Vec3 direction);

} // namespace tenon::render
