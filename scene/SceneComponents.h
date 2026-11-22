#pragma once

#include <cstdint>
#include <vector>

#include "scene/SceneEntity.h"
#include "scene/SceneMath.h"

namespace tenon::scene {

inline constexpr uint32_t kAllVisibilityLayers = 0xFFFFFFFFu;

/* Local-space transform plus hierarchy links. Read position/rotation/scale
 * through SceneWorld accessors and change them through its setters so the
 * cached world matrix stays coherent. */
struct Transform {
    Vec3 position{};
    Quat rotation{};
    Vec3 scale{1.0f, 1.0f, 1.0f};
    Entity parent{};
    std::vector<Entity> children;
    Mat4 world{};
    bool worldDirty = true;
};

struct MeshRenderer {
    uint32_t meshId = 0;
    uint32_t materialId = 0;
    /* Bit i selects visibility layer i; zero hides the renderer. The low eight
     * bits map to the renderer's 1..255 instance visibility field. */
    uint32_t visibilityMask = kAllVisibilityLayers;
};

enum class CameraProjection : uint32_t {
    Perspective = 1,
    Orthographic = 2,
};

/* Scene-owned camera POD carrying the same pose/projection fields as
 * TenonRenderCameraDesc, so conversion needs no second projection model.
 * Values use the engine right-handed, +Y-up convention; the enum values match
 * TenonRenderProjection. */
struct Camera {
    Vec3 position{0.0f, 0.0f, 2.0f};
    Vec3 target{};
    Vec3 up{0.0f, 1.0f, 0.0f};
    float verticalFovDegrees = 45.0f;
    float nearDistance = 0.01f;
    float farDistance = 1000.0f;
    float orthographicHeight = 2.0f;
    CameraProjection projection = CameraProjection::Perspective;
};

enum class LightType : uint32_t {
    Directional = 1,
    Point = 2,
    Spot = 3,
};

struct Light {
    LightType type = LightType::Point;
    Vec3 color{1.0f, 1.0f, 1.0f}; /* Linear RGB. */
    float intensity = 1.0f;
    float range = 10.0f; /* Point/spot reach; ignored for directional. */
    Vec3 direction{0.0f, 0.0f, -1.0f}; /* Scene space for directional/spot. */
    float innerConeDegrees = 30.0f; /* Spot only, must not exceed outer. */
    float outerConeDegrees = 45.0f;
};

} // namespace tenon::scene
