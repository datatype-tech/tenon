#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <vulkan/vulkan.h>

#include "mortis/MortisBuffer.h"
#include "render/VulkanOfflineGpuLayout.h"
#include "render/VulkanOfflineSceneDesc.h"
#include "render/VulkanOfflineStatus.h"
#include "render/VulkanRayTracingFunctions.h"
#include "tenon/render/RenderImage.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::render {

/**
 * Owns one built frame: flattened mesh buffers, one BLAS per mesh, a TLAS with
 * one instance per visible scene instance, and the material, light and sky
 * records consumed by the ray generation and closest-hit shaders.
 */
class VulkanOfflineScene {
  public:
    VulkanOfflineStatus build(VulkanContext& context,
                              const VulkanOfflineSceneDesc& desc,
                              const TenonRenderImageDesc& image, std::string& error);
    void shutdown(VkDevice device) noexcept;

    bool ready() const noexcept {
        return tlas_ != VK_NULL_HANDLE;
    }
    VkAccelerationStructureKHR topLevel() const noexcept {
        return tlas_;
    }
    uint32_t instanceCount() const noexcept {
        return instance_count_;
    }
    const VulkanOfflinePushConstants& camera() const noexcept {
        return camera_;
    }
    bool temporalEnabled() const noexcept {
        return camera_.pad[1] != 0;
    }
    const mortis::MortisBuffer& instanceRecords() const noexcept {
        return instances_;
    }
    const mortis::MortisBuffer& meshRecords() const noexcept {
        return meshes_;
    }
    const mortis::MortisBuffer& positions() const noexcept {
        return positions_;
    }
    const mortis::MortisBuffer& normals() const noexcept {
        return normals_;
    }
    const mortis::MortisBuffer& indices() const noexcept {
        return indices_;
    }
    const mortis::MortisBuffer& lights() const noexcept {
        return lights_;
    }
    const mortis::MortisBuffer& materials() const noexcept {
        return materials_;
    }
    const mortis::MortisBuffer& sky() const noexcept {
        return sky_;
    }
    const mortis::MortisBuffer& cameraHistory() const noexcept {
        return camera_history_;
    }
    /* Bumps when acceleration structures or uploaded buffers are recreated. */
    uint64_t uploadGeneration() const noexcept {
        return upload_generation_;
    }

  private:
    VulkanOfflineStatus prepareResources(const VulkanOfflineSceneDesc& desc,
                                         std::string& error);
    VulkanOfflineStatus prepareGeometry(const VulkanContext& context,
                                        const VulkanOfflineSceneDesc& desc,
                                        const TenonRenderImageDesc& image,
                                        std::string& error);
    bool upload(VulkanContext& context, std::string& error);
    bool buildAccelerations(VulkanContext& context, std::string& error);
    bool uploadUnchanged();
    void retainUpload();
    void clearCpuScratch();
    void releaseGpu(VkDevice device) noexcept;

    RayTracingFunctions functions_{};
    VulkanOfflinePushConstants camera_{};
    uint32_t instance_count_ = 0;
    uint32_t total_vertices_ = 0;
    uint32_t material_count_ = 0;
    std::vector<float> cpu_positions_;
    std::vector<float> cpu_normals_;
    std::vector<uint32_t> cpu_indices_;
    std::vector<VulkanOfflineGpuMesh> cpu_meshes_;
    std::vector<VulkanOfflineGpuInstance> cpu_instances_;
    std::vector<VulkanOfflineGpuLight> cpu_lights_;
    std::vector<VulkanOfflineGpuMaterial> cpu_materials_;
    VulkanOfflineGpuSky cpu_sky_{};
    VulkanOfflineGpuCameraHistory cpu_camera_history_{};
    std::vector<VkAccelerationStructureInstanceKHR> tlas_instances_;
    std::vector<uint32_t> primitive_counts_;

    mortis::MortisBuffer positions_;
    mortis::MortisBuffer normals_;
    mortis::MortisBuffer indices_;
    mortis::MortisBuffer meshes_;
    mortis::MortisBuffer instances_;
    mortis::MortisBuffer lights_;
    mortis::MortisBuffer materials_;
    mortis::MortisBuffer sky_;
    mortis::MortisBuffer camera_history_;
    mortis::MortisBuffer tlas_instance_buffer_;
    mortis::MortisBuffer tlas_buffer_;
    mortis::MortisBuffer tlas_scratch_;
    std::vector<mortis::MortisBuffer> blas_buffers_;
    std::vector<mortis::MortisBuffer> blas_scratch_;
    std::vector<VkAccelerationStructureKHR> blas_;
    VkAccelerationStructureKHR tlas_ = VK_NULL_HANDLE;
    uint64_t upload_generation_ = 0;
    std::vector<uint8_t> retained_upload_;
    std::vector<uint8_t> pending_upload_;
};

} // namespace tenon::render
