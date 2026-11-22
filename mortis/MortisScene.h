#pragma once

#include <string>

#include <vulkan/vulkan.h>

#include "mortis/MortisBuffer.h"
#include "render/VulkanRayTracingFunctions.h"

namespace tenon {
class VulkanContext;
}

namespace tenon::mortis {

// A single triangle is the first "tenon" of the ray tracing scene: it proves
// BLAS/TLAS construction before meshes and instances are introduced.
class MortisScene {
public:
    bool initialize(VulkanContext& context, std::string& error);
    void shutdown(VkDevice device) noexcept;
    VkAccelerationStructureKHR topLevel() const noexcept { return tlas_; }

private:
    bool createGeometry(VulkanContext& context, std::string& error);
    bool createBottomLevel(VulkanContext& context, std::string& error);
    bool createTopLevel(VulkanContext& context, std::string& error);
    bool buildAcceleration(VulkanContext& context,
                           VkAccelerationStructureBuildGeometryInfoKHR& build,
                           uint32_t primitive_count, std::string& error);
    bool createAcceleration(VulkanContext& context, VkDeviceSize size,
                            VkAccelerationStructureTypeKHR type,
                            MortisBuffer& buffer,
                            VkAccelerationStructureKHR& acceleration,
                            std::string& error);

    MortisBuffer vertices_;
    MortisBuffer indices_;
    MortisBuffer instances_;
    MortisBuffer blas_buffer_;
    MortisBuffer blas_scratch_;
    MortisBuffer tlas_buffer_;
    MortisBuffer tlas_scratch_;
    VkAccelerationStructureKHR blas_ = VK_NULL_HANDLE;
    VkAccelerationStructureKHR tlas_ = VK_NULL_HANDLE;
    RayTracingFunctions functions_{};
};

} // namespace tenon::mortis
