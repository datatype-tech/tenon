#include "render/VulkanOfflineScene.h"

#include <cstdint>
#include <cstring>
#include <utility>
#include <vector>

namespace tenon::render {
namespace {

void appendBytes(std::vector<uint8_t>& out, const void* data, size_t size) {
    const auto* bytes = static_cast<const uint8_t*>(data);
    out.insert(out.end(), bytes, bytes + size);
}

template <typename T>
void appendVector(std::vector<uint8_t>& out, const std::vector<T>& values) {
    const uint64_t count = values.size();
    appendBytes(out, &count, sizeof(count));
    if (!values.empty()) {
        appendBytes(out, values.data(), values.size() * sizeof(T));
    }
}

} // namespace

bool VulkanOfflineScene::uploadUnchanged() {
    std::vector<uint8_t> key;
    appendVector(key, cpu_positions_);
    appendVector(key, cpu_normals_);
    appendVector(key, cpu_indices_);
    appendVector(key, cpu_meshes_);
    appendVector(key, cpu_instances_);
    appendVector(key, cpu_lights_);
    appendVector(key, cpu_materials_);
    appendBytes(key, &cpu_sky_, sizeof(cpu_sky_));
    appendBytes(key, &cpu_camera_history_, sizeof(cpu_camera_history_));
    appendVector(key, tlas_instances_);
    appendVector(key, primitive_counts_);
    const uint32_t counts[3] = {instance_count_, total_vertices_, material_count_};
    appendBytes(key, counts, sizeof(counts));
    if (key == retained_upload_) {
        return true;
    }
    pending_upload_ = std::move(key);
    return false;
}

void VulkanOfflineScene::retainUpload() {
    retained_upload_ = std::move(pending_upload_);
}

void VulkanOfflineScene::clearCpuScratch() {
    std::vector<float>().swap(cpu_positions_);
    std::vector<float>().swap(cpu_normals_);
    std::vector<uint32_t>().swap(cpu_indices_);
    std::vector<VulkanOfflineGpuMesh>().swap(cpu_meshes_);
    std::vector<VulkanOfflineGpuInstance>().swap(cpu_instances_);
    std::vector<VulkanOfflineGpuLight>().swap(cpu_lights_);
    std::vector<VulkanOfflineGpuMaterial>().swap(cpu_materials_);
    cpu_sky_ = {};
    cpu_camera_history_ = {};
    std::vector<VkAccelerationStructureInstanceKHR>().swap(tlas_instances_);
    std::vector<uint32_t>().swap(primitive_counts_);
}

} // namespace tenon::render
