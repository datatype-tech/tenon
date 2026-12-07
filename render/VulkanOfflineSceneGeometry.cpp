#include "render/VulkanOfflineScene.h"

#include <algorithm>
#include <cmath>
#include <limits>

#include "render/RenderObjects.h"
#include "render/VulkanContext.h"
#include "render/VulkanOfflineCamera.h"
#include "render/VulkanOfflineTransform.h"

namespace tenon::render {
namespace {

constexpr uint32_t kMaxLights = 65536;
constexpr uint64_t kMaxInstanceCustomIndices = 1ull << 24;

bool finiteScalar(float value)
{
    return std::isfinite(value);
}

bool validColor(TenonRenderVec3 color)
{
    return finiteScalar(color.x) && finiteScalar(color.y) &&
           finiteScalar(color.z) && color.x >= 0.0f && color.x <= 1.0f &&
           color.y >= 0.0f && color.y <= 1.0f && color.z >= 0.0f &&
           color.z <= 1.0f;
}

bool validEnvironment(TenonRenderVec3 environment)
{
    return finiteScalar(environment.x) && finiteScalar(environment.y) &&
           finiteScalar(environment.z) && environment.x >= 0.0f &&
           environment.y >= 0.0f && environment.z >= 0.0f;
}

bool storageRangeFits(const VulkanContext& context, VkDeviceSize bytes,
                      const char* what, std::string& error)
{
    if (bytes > context.properties().limits.maxStorageBufferRange) {
        error = std::string(what) +
                " exceeds the device storage buffer range limit";
        return false;
    }
    return true;
}

} // namespace

VulkanOfflineStatus VulkanOfflineScene::prepareGeometry(
    const VulkanContext& context, const VulkanOfflineSceneDesc& desc,
    const TenonRenderImageDesc& image, std::string& error)
{
    if (desc.geometry == nullptr || desc.camera == nullptr) {
        error = "null offline scene geometry or camera";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (!validEnvironment(desc.environment)) {
        error = "environment color must be finite and non-negative";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (!buildOfflineCamera(*desc.camera, image.extent, camera_, error)) {
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (!buildOfflineCameraHistory(*desc.camera, desc.previous_camera,
                                   image.extent, cpu_camera_history_,
                                   error)) {
        return VulkanOfflineStatus::InvalidArgument;
    }
    camera_.sample_count = image.samples_per_pixel;
    camera_.random_seed = desc.random_seed;
    camera_.light_count = desc.light_count;
    camera_.pad[0] = image.aov_flags;
    camera_.jitter[0] = desc.jitter_x_pixels;
    camera_.jitter[1] = desc.jitter_y_pixels;
    camera_.aperture_radius = desc.aperture_radius;
    camera_.focus_distance = desc.focus_distance;
    camera_.exposure_ev = desc.lens_exposure_ev;
    camera_.pad[1] = desc.frame_index > 0 && desc.previous_camera != nullptr &&
                             desc.reset_temporal_history == 0
                         ? 1u
                         : 0u;
    camera_.environment[0] = desc.environment.x;
    camera_.environment[1] = desc.environment.y;
    camera_.environment[2] = desc.environment.z;

    const GeometryLibraryState& geometry = desc.geometry->state;
    const std::vector<GeometryMesh>& mesh_list = geometry.meshes();
    if (mesh_list.empty()) {
        error = "render scene has no visible nondegenerate triangles";
        return VulkanOfflineStatus::InvalidArgument;
    }

    const uint64_t max_vertex =
        std::numeric_limits<uint32_t>::max();
    const uint64_t max_index = std::numeric_limits<uint32_t>::max();
    uint64_t vertex_total = 0;
    uint64_t index_total = 0;
    cpu_meshes_.resize(mesh_list.size());
    for (size_t mesh_index = 0; mesh_index < mesh_list.size(); ++mesh_index) {
        const GeometryMesh& mesh = mesh_list[mesh_index];
        if (mesh.vertices.empty() || mesh.indices.empty() ||
            mesh.indices.size() % 3 != 0) {
            error = "mesh has no usable triangle list";
            return VulkanOfflineStatus::InvalidArgument;
        }
        if (vertex_total + mesh.vertices.size() > max_vertex ||
            index_total + mesh.indices.size() > max_index) {
            error = "scene geometry exceeds 32-bit vertex or index addressing";
            return VulkanOfflineStatus::Unsupported;
        }
        for (uint32_t index : mesh.indices) {
            if (index >= mesh.vertices.size()) {
                error = "mesh index is outside vertex range";
                return VulkanOfflineStatus::InvalidArgument;
            }
        }
        VulkanOfflineGpuMesh& record = cpu_meshes_[mesh_index];
        record.index_offset = static_cast<uint32_t>(index_total);
        record.vertex_offset = static_cast<uint32_t>(vertex_total);
        record.primitive_count =
            static_cast<uint32_t>(mesh.indices.size() / 3u);
        if (record.primitive_count >
            context.accelerationStructureProperties().maxPrimitiveCount) {
            error = "mesh triangle count exceeds the device limit";
            return VulkanOfflineStatus::Unsupported;
        }
        vertex_total += mesh.vertices.size();
        index_total += mesh.indices.size();
    }
    const VkDeviceSize position_bytes =
        static_cast<VkDeviceSize>(vertex_total) * 4u * sizeof(float);
    const VkDeviceSize normal_bytes = position_bytes;
    const VkDeviceSize index_bytes =
        static_cast<VkDeviceSize>(index_total) * sizeof(uint32_t);
    if (!storageRangeFits(context, position_bytes, "scene positions", error) ||
        !storageRangeFits(context, normal_bytes, "scene normals", error) ||
        !storageRangeFits(context, index_bytes, "scene indices", error)) {
        return VulkanOfflineStatus::Unsupported;
    }

    cpu_positions_.reserve(static_cast<size_t>(vertex_total) * 4u);
    cpu_normals_.reserve(static_cast<size_t>(vertex_total) * 4u);
    cpu_indices_.reserve(static_cast<size_t>(index_total));
    for (const GeometryMesh& mesh : mesh_list) {
        for (const GeometryVertex& vertex : mesh.vertices) {
            cpu_positions_.push_back(vertex.value.position.x);
            cpu_positions_.push_back(vertex.value.position.y);
            cpu_positions_.push_back(vertex.value.position.z);
            cpu_positions_.push_back(0.0f);
            cpu_normals_.push_back(vertex.value.normal.x);
            cpu_normals_.push_back(vertex.value.normal.y);
            cpu_normals_.push_back(vertex.value.normal.z);
            cpu_normals_.push_back(0.0f);
        }
        cpu_indices_.insert(cpu_indices_.end(), mesh.indices.begin(),
                            mesh.indices.end());
    }
    total_vertices_ = static_cast<uint32_t>(vertex_total);
    primitive_counts_.resize(mesh_list.size());
    for (size_t index = 0; index < mesh_list.size(); ++index) {
        primitive_counts_[index] = cpu_meshes_[index].primitive_count;
    }

    const uint64_t instance_limit = std::min<uint64_t>(
        kMaxInstanceCustomIndices,
        context.accelerationStructureProperties().maxInstanceCount);
    const std::vector<GeometryInstance>& instance_list = geometry.instances();
    for (const GeometryInstance& instance : instance_list) {
        if (instance.visibility_mask == 0) {
            continue;
        }
        if (instance.mesh_index >= mesh_list.size()) {
            error = "instance refers to an invalid mesh";
            return VulkanOfflineStatus::InvalidArgument;
        }
        if (!validColor(instance.base_color)) {
            error = "instance base color must be finite and in 0..1";
            return VulkanOfflineStatus::InvalidArgument;
        }
        if (instance.material_index != UINT32_MAX &&
            instance.material_index >= material_count_) {
            error = "instance refers to an unknown material";
            return VulkanOfflineStatus::InvalidArgument;
        }
        if (cpu_instances_.size() >= instance_limit) {
            error = "visible instance count exceeds the device limit";
            return VulkanOfflineStatus::Unsupported;
        }
        VulkanOfflineGpuInstance gpu{};
        gpu.base_color[0] = instance.base_color.x;
        gpu.base_color[1] = instance.base_color.y;
        gpu.base_color[2] = instance.base_color.z;
        gpu.base_color[3] = 1.0f;
        gpu.mesh_index = instance.mesh_index;
        gpu.material_index = instance.material_index;
        gpu.inverse_scale[0] = 1.0f / instance.transform.scale.x;
        gpu.inverse_scale[1] = 1.0f / instance.transform.scale.y;
        gpu.inverse_scale[2] = 1.0f / instance.transform.scale.z;
        if (!buildOfflineInstanceMatrix(instance.transform, gpu.transform)) {
            error = "instance transform has a zero quaternion";
            return VulkanOfflineStatus::InvalidArgument;
        }
        cpu_instances_.push_back(gpu);

        VkAccelerationStructureInstanceKHR tlas{};
        for (int row = 0; row < 3; ++row) {
            for (int column = 0; column < 4; ++column) {
                tlas.transform.matrix[row][column] = gpu.transform[row][column];
            }
        }
        tlas.instanceCustomIndex =
            static_cast<uint32_t>(cpu_instances_.size() - 1u);
        tlas.mask = 0xFF;
        tlas.instanceShaderBindingTableRecordOffset = 0;
        tlas.flags = VK_GEOMETRY_INSTANCE_TRIANGLE_FACING_CULL_DISABLE_BIT_KHR;
        tlas_instances_.push_back(tlas);
    }
    if (cpu_instances_.empty()) {
        error = "render scene has no visible nondegenerate triangles";
        return VulkanOfflineStatus::InvalidArgument;
    }
    const VkDeviceSize instance_bytes =
        static_cast<VkDeviceSize>(cpu_instances_.size()) *
        sizeof(VulkanOfflineGpuInstance);
    const VkDeviceSize mesh_bytes =
        static_cast<VkDeviceSize>(cpu_meshes_.size()) *
        sizeof(VulkanOfflineGpuMesh);
    const VkDeviceSize light_bytes =
        static_cast<VkDeviceSize>(std::max<size_t>(cpu_lights_.size(), 1u)) *
        sizeof(VulkanOfflineGpuLight);
    const VkDeviceSize material_bytes =
        static_cast<VkDeviceSize>(cpu_materials_.size()) *
        sizeof(VulkanOfflineGpuMaterial);
    if (!storageRangeFits(context, instance_bytes, "scene instances", error) ||
        !storageRangeFits(context, mesh_bytes, "scene meshes", error) ||
        !storageRangeFits(context, light_bytes, "scene lights", error) ||
        !storageRangeFits(context, material_bytes, "scene materials", error) ||
        !storageRangeFits(context, sizeof(VulkanOfflineGpuSky),
                          "scene sky", error)) {
        return VulkanOfflineStatus::Unsupported;
    }
    instance_count_ = static_cast<uint32_t>(cpu_instances_.size());
    return VulkanOfflineStatus::Ok;
}

} // namespace tenon::render
