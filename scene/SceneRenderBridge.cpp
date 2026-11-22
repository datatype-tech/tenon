#include "scene/SceneRenderBridge.h"

#include <cmath>
#include <unordered_set>

#include "scene/SceneIteration.h"

namespace tenon::scene {
namespace {

uint64_t entityKey(Entity entity)
{
    return (static_cast<uint64_t>(entity.generation) << 32u) | entity.index;
}

bool decompose(const Mat4& matrix, TenonRenderTransform& out)
{
    const Vec3 column0{matrix.m[0], matrix.m[1], matrix.m[2]};
    const Vec3 column1{matrix.m[4], matrix.m[5], matrix.m[6]};
    const Vec3 column2{matrix.m[8], matrix.m[9], matrix.m[10]};
    const float scale_x = std::sqrt(dot(column0, column0));
    const float scale_y = std::sqrt(dot(column1, column1));
    const float scale_z = std::sqrt(dot(column2, column2));
    if (!(scale_x > 1.0e-8f) || !(scale_y > 1.0e-8f) ||
        !(scale_z > 1.0e-8f) || !std::isfinite(scale_x) ||
        !std::isfinite(scale_y) || !std::isfinite(scale_z)) {
        return false;
    }
    Vec3 x_axis{column0.x / scale_x, column0.y / scale_x,
                column0.z / scale_x};
    const Vec3 y_axis{column1.x / scale_y, column1.y / scale_y,
                      column1.z / scale_y};
    Vec3 z_axis{column2.x / scale_z, column2.y / scale_z,
                column2.z / scale_z};
    float sx = scale_x;
    if (dot(cross(x_axis, y_axis), z_axis) < 0.0f) {
        sx = -sx;
        x_axis = multiply(x_axis, -1.0f);
    }
    const float trace = x_axis.x + y_axis.y + z_axis.z;
    Quat rotation;
    if (trace > 0.0f) {
        const float s = std::sqrt(trace + 1.0f) * 2.0f;
        rotation.w = 0.25f * s;
        rotation.x = (y_axis.z - z_axis.y) / s;
        rotation.y = (z_axis.x - x_axis.z) / s;
        rotation.z = (x_axis.y - y_axis.x) / s;
    } else if (x_axis.x > y_axis.y && x_axis.x > z_axis.z) {
        const float s = std::sqrt(1.0f + x_axis.x - y_axis.y - z_axis.z) *
                        2.0f;
        rotation.w = (y_axis.z - z_axis.y) / s;
        rotation.x = 0.25f * s;
        rotation.y = (y_axis.x + x_axis.y) / s;
        rotation.z = (z_axis.x + x_axis.z) / s;
    } else if (y_axis.y > z_axis.z) {
        const float s = std::sqrt(1.0f + y_axis.y - x_axis.x - z_axis.z) *
                        2.0f;
        rotation.w = (z_axis.x - x_axis.z) / s;
        rotation.x = (y_axis.x + x_axis.y) / s;
        rotation.y = 0.25f * s;
        rotation.z = (z_axis.y + y_axis.z) / s;
    } else {
        const float s = std::sqrt(1.0f + z_axis.z - x_axis.x - y_axis.y) *
                        2.0f;
        rotation.w = (x_axis.y - y_axis.x) / s;
        rotation.x = (z_axis.x + x_axis.z) / s;
        rotation.y = (z_axis.y + y_axis.z) / s;
        rotation.z = 0.25f * s;
    }
    Quat normalized;
    if (!normalizeQuaternion(rotation, normalized)) {
        return false;
    }
    out.position = {matrix.m[12], matrix.m[13], matrix.m[14]};
    out.rotation = {normalized.x, normalized.y, normalized.z, normalized.w};
    out.scale = {sx, scale_y, scale_z};
    return true;
}

} // namespace

bool sceneTransformToRender(Entity entity, SceneWorld& world,
                            TenonRenderTransform& out)
{
    return decompose(world.worldTransform(entity), out);
}

TenonRenderCameraDesc sceneCameraToRender(const Camera& camera)
{
    TenonRenderCameraDesc out{};
    out.struct_size = sizeof(TenonRenderCameraDesc);
    out.position = {camera.position.x, camera.position.y, camera.position.z};
    out.target = {camera.target.x, camera.target.y, camera.target.z};
    out.up = {camera.up.x, camera.up.y, camera.up.z};
    out.vertical_fov_degrees = camera.verticalFovDegrees;
    out.near_distance = camera.nearDistance;
    out.far_distance = camera.farDistance;
    out.orthographic_height = camera.orthographicHeight;
    out.projection =
        camera.projection == CameraProjection::Orthographic
            ? TENON_RENDER_PROJECTION_ORTHOGRAPHIC
            : TENON_RENDER_PROJECTION_PERSPECTIVE;
    return out;
}

TenonRenderLight sceneLightToRender(const Light& light,
                                    const TenonRenderTransform& transform)
{
    TenonRenderLight out{};
    out.struct_size = sizeof(TenonRenderLight);
    out.position = transform.position;
    out.direction = {light.direction.x, light.direction.y, light.direction.z};
    out.color = {light.color.x, light.color.y, light.color.z};
    out.intensity = light.intensity;
    out.range = light.range;
    out.inner_cone_degrees = light.innerConeDegrees;
    out.outer_cone_degrees = light.outerConeDegrees;
    switch (light.type) {
    case LightType::Directional:
        out.type = TENON_RENDER_LIGHT_DIRECTIONAL;
        break;
    case LightType::Point:
        out.type = TENON_RENDER_LIGHT_POINT;
        break;
    case LightType::Spot:
        out.type = TENON_RENDER_LIGHT_SPOT;
        break;
    }
    return out;
}

bool SceneRenderInstances::sync(
    SceneWorld& world, const std::vector<SceneMeshBinding>& bindings,
    TenonRenderGeometryLibrary* library, std::string& error)
{
    if (library == nullptr) {
        error = "scene render bridge needs a geometry library";
        return false;
    }
    std::unordered_map<uint32_t, const SceneMeshBinding*> bindingByMesh;
    for (const SceneMeshBinding& binding : bindings) {
        bindingByMesh[binding.meshId] = &binding;
    }
    std::unordered_set<uint64_t> seen;
    active_.clear();
    for (SceneMeshView view(world); view.next();) {
        const Entity entity = view.entity();
        const MeshRenderer& mesh = view.meshRenderer();
        const auto binding = bindingByMesh.find(mesh.meshId);
        if (binding == bindingByMesh.end()) {
            error = "scene mesh has no render mesh binding";
            return false;
        }
        TenonRenderTransform transform{};
        if (!sceneTransformToRender(entity, world, transform)) {
            error = "scene mesh has a singular world transform";
            return false;
        }
        const uint64_t key = entityKey(entity);
        const auto existing = instanceByEntity_.find(key);
        uint32_t instance = UINT32_MAX;
        if (existing != instanceByEntity_.end()) {
            instance = existing->second;
            if (tenon_render_geometry_library_update_instance(library, instance,
                                                              &transform) !=
                TENON_OK) {
                error = "geometry library rejected a scene instance update";
                return false;
            }
        } else {
            TenonRenderInstanceDesc desc{};
            desc.struct_size = sizeof(TenonRenderInstanceDesc);
            desc.transform = transform;
            desc.mesh_index = binding->second->renderMeshIndex;
            desc.visibility_mask = mesh.visibilityMask == 0 ? 0u : 1u;
            desc.base_color = {1.0f, 1.0f, 1.0f};
            desc.material_index = binding->second->materialIndex;
            if (tenon_render_geometry_library_add_instance(library, &desc,
                                                           &instance) !=
                TENON_OK) {
                error = "geometry library rejected a scene instance update";
                return false;
            }
            instanceByEntity_[key] = instance;
        }
        if (mesh.visibilityMask == 0) {
            tenon_render_geometry_library_set_instance_visibility(library,
                                                                  instance, 0);
        }
        active_.push_back(instance);
        seen.insert(key);
    }
    for (auto iterator = instanceByEntity_.begin();
         iterator != instanceByEntity_.end();) {
        if (seen.find(iterator->first) != seen.end()) {
            ++iterator;
            continue;
        }
        tenon_render_geometry_library_set_instance_visibility(
            library, iterator->second, 0);
        iterator = instanceByEntity_.erase(iterator);
    }
    return true;
}

void SceneRenderInstances::reset() noexcept
{
    instanceByEntity_.clear();
    active_.clear();
}

} // namespace tenon::scene
