#include "render/VulkanOfflinePipeline.h"

#include "render/VulkanContext.h"
#include "render/VulkanOfflineAov.h"
#include "render/VulkanOfflineHistory.h"
#include "render/VulkanOfflineScene.h"
#include "render/VulkanOfflineTarget.h"

namespace tenon::render {

VulkanOfflineStatus VulkanOfflinePipeline::initialize(VulkanContext& context,
                                                      std::string& error) {
    if (!context.rayTracingEnabled()) {
        error = "ray tracing is not enabled on the device";
        return VulkanOfflineStatus::Unsupported;
    }
    shutdown(context.device());
    functions_ = context.rayTracingFunctions();
    if (!createDescriptorLayout(context.device(), error) ||
        !createPipeline(context, error) || !createShaderBindingTable(context, error)) {
        shutdown(context.device());
        return VulkanOfflineStatus::DeviceError;
    }
    return VulkanOfflineStatus::Ok;
}

void VulkanOfflinePipeline::shutdown(VkDevice device) noexcept {
    if (device != VK_NULL_HANDLE) {
        if (descriptor_pool_ != VK_NULL_HANDLE) {
            vkDestroyDescriptorPool(device, descriptor_pool_, nullptr);
        }
        if (pipeline_ != VK_NULL_HANDLE) {
            vkDestroyPipeline(device, pipeline_, nullptr);
        }
        if (pipeline_layout_ != VK_NULL_HANDLE) {
            vkDestroyPipelineLayout(device, pipeline_layout_, nullptr);
        }
        if (descriptor_layout_ != VK_NULL_HANDLE) {
            vkDestroyDescriptorSetLayout(device, descriptor_layout_, nullptr);
        }
        shader_binding_table_.destroy(device);
    }
    descriptor_pool_ = VK_NULL_HANDLE;
    descriptor_set_ = VK_NULL_HANDLE;
    bound_generation_ = 0;
    bound_target_ = VK_NULL_HANDLE;
    bound_history_ = VK_NULL_HANDLE;
    bound_aov_[0] = VK_NULL_HANDLE;
    bound_aov_[1] = VK_NULL_HANDLE;
    bound_aov_[2] = VK_NULL_HANDLE;
    pipeline_ = VK_NULL_HANDLE;
    pipeline_layout_ = VK_NULL_HANDLE;
    descriptor_layout_ = VK_NULL_HANDLE;
    raygen_ = {};
    miss_ = {};
    hit_ = {};
    functions_ = {};
}

VulkanOfflineStatus VulkanOfflinePipeline::update(VulkanContext& context,
                                                  const VulkanOfflineScene& scene,
                                                  const VulkanOfflineTarget& target,
                                                  const VulkanOfflineAov& aov,
                                                  const VulkanOfflineHistory& history,
                                                  std::string& error) {
    if (pipeline_ == VK_NULL_HANDLE || descriptor_pool_ == VK_NULL_HANDLE ||
        scene.topLevel() == VK_NULL_HANDLE || target.view() == VK_NULL_HANDLE) {
        error = "offline ray tracing pipeline is not ready";
        return VulkanOfflineStatus::DeviceError;
    }
    if (descriptor_set_ != VK_NULL_HANDLE &&
        bound_generation_ == scene.uploadGeneration() &&
        bound_target_ == target.view() && bound_history_ == history.view() &&
        bound_aov_[0] == aov.buffer(0) && bound_aov_[1] == aov.buffer(1) &&
        bound_aov_[2] == aov.buffer(2)) {
        return VulkanOfflineStatus::Ok;
    }
    if (vkResetDescriptorPool(context.device(), descriptor_pool_, 0) != VK_SUCCESS) {
        error = "failed to reset the offline descriptor pool";
        return VulkanOfflineStatus::DeviceError;
    }
    VkDescriptorSetAllocateInfo allocation{};
    allocation.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    allocation.descriptorPool = descriptor_pool_;
    allocation.descriptorSetCount = 1;
    allocation.pSetLayouts = &descriptor_layout_;
    if (vkAllocateDescriptorSets(context.device(), &allocation, &descriptor_set_) !=
        VK_SUCCESS) {
        error = "failed to allocate the offline descriptor set";
        return VulkanOfflineStatus::DeviceError;
    }

    VkAccelerationStructureKHR top_level = scene.topLevel();
    VkWriteDescriptorSetAccelerationStructureKHR acceleration{};
    acceleration.sType =
        VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR;
    acceleration.accelerationStructureCount = 1;
    acceleration.pAccelerationStructures = &top_level;

    VkDescriptorImageInfo image{};
    image.imageView = target.view();
    image.imageLayout = VK_IMAGE_LAYOUT_GENERAL;
    VkDescriptorImageInfo history_image{};
    history_image.imageView = history.view();
    history_image.imageLayout = VK_IMAGE_LAYOUT_GENERAL;

    const mortis::MortisBuffer* buffers[8] = {
        &scene.instanceRecords(), &scene.meshRecords(), &scene.positions(),
        &scene.indices(),         &scene.lights(),      &scene.normals(),
        &scene.materials(),       &scene.sky()};
    VkDescriptorBufferInfo buffer_infos[8]{};
    for (uint32_t index = 0; index < 8; ++index) {
        buffer_infos[index].buffer = buffers[index]->buffer;
        buffer_infos[index].offset = 0;
        buffer_infos[index].range = VK_WHOLE_SIZE;
    }
    VkDescriptorBufferInfo camera_history{};
    camera_history.buffer = scene.cameraHistory().buffer;
    camera_history.offset = 0;
    camera_history.range = VK_WHOLE_SIZE;
    VkDescriptorBufferInfo aov_infos[3]{};
    for (uint32_t index = 0; index < 3; ++index) {
        aov_infos[index].buffer = aov.buffer(index);
        aov_infos[index].offset = 0;
        aov_infos[index].range = VK_WHOLE_SIZE;
    }

    VkWriteDescriptorSet writes[15]{};
    for (VkWriteDescriptorSet& write : writes) {
        write.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
        write.dstSet = descriptor_set_;
        write.descriptorCount = 1;
    }
    writes[0].dstBinding = 0;
    writes[0].descriptorType = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR;
    writes[0].pNext = &acceleration;
    writes[1].dstBinding = 1;
    writes[1].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    writes[1].pImageInfo = &image;
    for (uint32_t index = 0; index < 8; ++index) {
        writes[index + 2].dstBinding = index + 2;
        writes[index + 2].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
        writes[index + 2].pBufferInfo = &buffer_infos[index];
    }
    for (uint32_t index = 0; index < 3; ++index) {
        writes[index + 10].dstBinding = index + 10;
        writes[index + 10].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
        writes[index + 10].pBufferInfo = &aov_infos[index];
    }
    writes[13].dstBinding = 13;
    writes[13].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    writes[13].pBufferInfo = &camera_history;
    writes[14].dstBinding = 14;
    writes[14].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    writes[14].pImageInfo = &history_image;
    vkUpdateDescriptorSets(context.device(), 15, writes, 0, nullptr);
    bound_generation_ = scene.uploadGeneration();
    bound_target_ = target.view();
    bound_history_ = history.view();
    bound_aov_[0] = aov.buffer(0);
    bound_aov_[1] = aov.buffer(1);
    bound_aov_[2] = aov.buffer(2);
    return VulkanOfflineStatus::Ok;
}

void VulkanOfflinePipeline::trace(
    VkCommandBuffer command, VkExtent2D extent,
    const VulkanOfflinePushConstants& camera) const noexcept {
    vkCmdBindPipeline(command, VK_PIPELINE_BIND_POINT_RAY_TRACING_KHR, pipeline_);
    vkCmdBindDescriptorSets(command, VK_PIPELINE_BIND_POINT_RAY_TRACING_KHR,
                            pipeline_layout_, 0, 1, &descriptor_set_, 0, nullptr);
    vkCmdPushConstants(command, pipeline_layout_, VK_SHADER_STAGE_RAYGEN_BIT_KHR, 0,
                       static_cast<uint32_t>(sizeof(camera)), &camera);
    VkStridedDeviceAddressRegionKHR callable{};
    functions_.cmdTraceRays(command, &raygen_, &miss_, &hit_, &callable, extent.width,
                            extent.height, 1);
}

} // namespace tenon::render
