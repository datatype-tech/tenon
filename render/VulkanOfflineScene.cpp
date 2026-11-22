#include "render/VulkanOfflineScene.h"

#include <cstring>

#include "render/VulkanContext.h"

namespace tenon::render {
namespace {

bool uploadBuffer(VulkanContext& context, VkDeviceSize size,
                  VkBufferUsageFlags usage, const void* data,
                  mortis::MortisBuffer& out, std::string& error)
{
    if (!mortis::createHostVisibleBuffer(context.physical_device(),
                                         context.device(), size, usage, out,
                                         error)) {
        return false;
    }
    if (data != nullptr && size != 0) {
        std::memcpy(out.mapped, data, static_cast<size_t>(size));
    }
    return true;
}

VkDeviceSize byteSize(size_t count, size_t element_size)
{
    return static_cast<VkDeviceSize>(count) *
           static_cast<VkDeviceSize>(element_size);
}

} // namespace

VulkanOfflineStatus VulkanOfflineScene::build(
    VulkanContext& context, const VulkanOfflineSceneDesc& desc,
    const TenonRenderImageDesc& image, std::string& error)
{
    shutdown(context.device());
    if (!context.rayTracingEnabled()) {
        error = "Vulkan ray tracing is not enabled on the headless device";
        return VulkanOfflineStatus::Unsupported;
    }
    functions_ = context.rayTracingFunctions();
    VulkanOfflineStatus status = prepareResources(desc, error);
    if (status == VulkanOfflineStatus::Ok) {
        status = prepareGeometry(context, desc, image, error);
    }
    if (status != VulkanOfflineStatus::Ok) {
        shutdown(context.device());
        return status;
    }
    if (!upload(context, error) || !buildAccelerations(context, error)) {
        shutdown(context.device());
        return VulkanOfflineStatus::DeviceError;
    }
    std::vector<float>().swap(cpu_positions_);
    std::vector<float>().swap(cpu_normals_);
    std::vector<uint32_t>().swap(cpu_indices_);
    std::vector<VulkanOfflineGpuMesh>().swap(cpu_meshes_);
    std::vector<VulkanOfflineGpuInstance>().swap(cpu_instances_);
    std::vector<VulkanOfflineGpuLight>().swap(cpu_lights_);
    std::vector<VulkanOfflineGpuMaterial>().swap(cpu_materials_);
    cpu_sky_ = {};
    std::vector<VkAccelerationStructureInstanceKHR>().swap(tlas_instances_);
    std::vector<uint32_t>().swap(primitive_counts_);
    error.clear();
    return VulkanOfflineStatus::Ok;
}

void VulkanOfflineScene::shutdown(VkDevice device) noexcept
{
    if (device != VK_NULL_HANDLE) {
        if (functions_.destroyAccelerationStructure != nullptr) {
            if (tlas_ != VK_NULL_HANDLE) {
                functions_.destroyAccelerationStructure(device, tlas_, nullptr);
            }
            for (VkAccelerationStructureKHR blas : blas_) {
                if (blas != VK_NULL_HANDLE) {
                    functions_.destroyAccelerationStructure(device, blas,
                                                            nullptr);
                }
            }
        }
        for (mortis::MortisBuffer& buffer : blas_scratch_) {
            buffer.destroy(device);
        }
        for (mortis::MortisBuffer& buffer : blas_buffers_) {
            buffer.destroy(device);
        }
        tlas_scratch_.destroy(device);
        tlas_buffer_.destroy(device);
        tlas_instance_buffer_.destroy(device);
        sky_.destroy(device);
        camera_history_.destroy(device);
        materials_.destroy(device);
        lights_.destroy(device);
        instances_.destroy(device);
        normals_.destroy(device);
        meshes_.destroy(device);
        indices_.destroy(device);
        positions_.destroy(device);
    }
    blas_.clear();
    blas_buffers_.clear();
    blas_scratch_.clear();
    tlas_ = VK_NULL_HANDLE;
    functions_ = {};
    camera_ = {};
    instance_count_ = 0;
    total_vertices_ = 0;
    material_count_ = 0;
    cpu_positions_.clear();
    cpu_normals_.clear();
    cpu_indices_.clear();
    cpu_meshes_.clear();
    cpu_instances_.clear();
    cpu_lights_.clear();
    cpu_materials_.clear();
    cpu_sky_ = {};
    cpu_camera_history_ = {};
    tlas_instances_.clear();
    primitive_counts_.clear();
}

bool VulkanOfflineScene::upload(VulkanContext& context, std::string& error)
{
    const VkBufferUsageFlags geometry_usage =
        VK_BUFFER_USAGE_ACCELERATION_STRUCTURE_BUILD_INPUT_READ_ONLY_BIT_KHR |
        VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT |
        VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    const VkBufferUsageFlags record_usage = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    if (!uploadBuffer(context, byteSize(cpu_positions_.size(), sizeof(float)),
                      geometry_usage, cpu_positions_.data(), positions_,
                      error) ||
        !uploadBuffer(context, byteSize(cpu_normals_.size(), sizeof(float)),
                      record_usage, cpu_normals_.data(), normals_, error) ||
        !uploadBuffer(context, byteSize(cpu_indices_.size(), sizeof(uint32_t)),
                      geometry_usage, cpu_indices_.data(), indices_, error) ||
        !uploadBuffer(context, byteSize(cpu_meshes_.size(),
                                        sizeof(VulkanOfflineGpuMesh)),
                      record_usage, cpu_meshes_.data(), meshes_, error) ||
        !uploadBuffer(context, byteSize(cpu_instances_.size(),
                                        sizeof(VulkanOfflineGpuInstance)),
                      record_usage, cpu_instances_.data(), instances_, error)) {
        return false;
    }

    const VulkanOfflineGpuLight empty_light{};
    const void* light_data = cpu_lights_.empty()
        ? static_cast<const void*>(&empty_light)
        : static_cast<const void*>(cpu_lights_.data());
    const size_t light_count = cpu_lights_.empty() ? 1u : cpu_lights_.size();
    if (!uploadBuffer(context,
                      byteSize(light_count, sizeof(VulkanOfflineGpuLight)),
                      record_usage, light_data, lights_, error) ||
        !uploadBuffer(context,
                      byteSize(cpu_materials_.size(),
                               sizeof(VulkanOfflineGpuMaterial)),
                      record_usage, cpu_materials_.data(), materials_, error)) {
        return false;
    }
    if (!uploadBuffer(context, sizeof(VulkanOfflineGpuSky), record_usage,
                      &cpu_sky_, sky_, error)) {
        return false;
    }
    return uploadBuffer(context, sizeof(VulkanOfflineGpuCameraHistory),
                        record_usage, &cpu_camera_history_, camera_history_,
                        error);
}

} // namespace tenon::render
