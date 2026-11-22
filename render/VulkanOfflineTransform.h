#pragma once

#include "tenon/render/RenderTypes.h"

namespace tenon::render {

/**
 * Builds a row-major object-to-world matrix with the public transform order:
 * scale, then rotate by the normalized quaternion, then translate. Returns
 * false for a zero-length quaternion.
 */
bool buildOfflineInstanceMatrix(const TenonRenderTransform& transform,
                                float out[3][4]) noexcept;

} // namespace tenon::render
