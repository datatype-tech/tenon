#pragma once

#include <string>

#include "tenon/render/RenderCamera.h"

namespace tenon::render {

struct CameraState {
    TenonRenderCameraDesc desc{};

    CameraState() noexcept;
    bool set(const TenonRenderCameraDesc& value, std::string& error);
    bool setLookAt(TenonRenderVec3 position, TenonRenderVec3 target,
                   TenonRenderVec3 up, std::string& error);
    bool setProjection(TenonRenderProjection projection,
                       float vertical_fov_degrees, float orthographic_height,
                       float near_distance, float far_distance,
                       std::string& error);
};

} // namespace tenon::render
