#pragma once

#include <cstdint>
#include <limits>
#include <string>
#include <vector>

#include "render/RenderMath.h"
#include "tenon/render/RenderLight.h"
#include "tenon/render/RenderSky.h"

namespace tenon::render {

struct Rng;

struct FrameLight {
    TenonRenderLightType type = TENON_RENDER_LIGHT_DIRECTIONAL;
    Vec3 position{};
    Vec3 direction{};
    Vec3 color{};
    float intensity = 0.0f;
    float range = 0.0f;
    float cosInner = 1.0f;
    float cosOuter = -1.0f;
    float angularRadius = 0.0f;
    bool castsShadow = true;
};

bool prepareLights(const TenonRenderLight* lights, uint32_t count,
                   std::vector<FrameLight>& out, std::string& error);
bool validateSky(const TenonRenderSky* sky, std::string& error);
Vec3 skyRadiance(const TenonRenderSky* sky, Vec3 environment, Vec3 direction);
bool sampleLight(const FrameLight& light, Vec3 position, Vec3& direction,
                 Vec3& radiance, float& distance, Rng& rng);

} // namespace tenon::render
