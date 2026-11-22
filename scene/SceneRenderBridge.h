#pragma once

#include <cstddef>
#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

#include "scene/SceneComponents.h"
#include "scene/SceneWorld.h"
#include "tenon/render/RenderCamera.h"
#include "tenon/TenonApi.h"
#include "tenon/render/RenderGeometry.h"
#include "tenon/render/RenderMaterial.h"
#include "tenon/render/RenderLight.h"

namespace tenon::scene {

struct SceneMeshBinding {
    uint32_t meshId = 0;
    uint32_t renderMeshIndex = 0;
    uint32_t materialIndex = TENON_RENDER_INVALID_MATERIAL;
};

/* Mirrors alive scene mesh renderers into a render geometry library. Entity
 * handles are the identity key, so component storage reordering does not
 * create duplicate instances. Call sync after scene topology or transforms
 * change; removed renderers are hidden. */
class SceneRenderInstances {
public:
    bool sync(SceneWorld& world, const std::vector<SceneMeshBinding>& bindings,
              TenonRenderGeometryLibrary* library, std::string& error);
    void reset() noexcept;
    std::size_t activeCount() const noexcept { return active_.size(); }

private:
    std::unordered_map<uint64_t, uint32_t> instanceByEntity_;
    std::vector<uint32_t> active_;
};

bool sceneTransformToRender(Entity entity, SceneWorld& world,
                            TenonRenderTransform& out);
TenonRenderCameraDesc sceneCameraToRender(const Camera& camera);
TenonRenderLight sceneLightToRender(const Light& light,
                                    const TenonRenderTransform& transform);

} // namespace tenon::scene
