#include "mortis/MortisPipeline.h"

#include "mortis/MortisTarget.h"
#include "render/VulkanContext.h"

namespace tenon::mortis {
bool MortisPipeline::initialize(VulkanContext& context,
                                VkAccelerationStructureKHR top_level,
                                MortisTarget& target,
                                uint32_t max_ray_recursion,
                                std::string& error)
{
    top_level_ = top_level;
    functions_ = context.rayTracingFunctions();
    camera_.origin[0] = 0.0f;
    camera_.origin[1] = 0.0f;
    camera_.origin[2] = 2.0f;
    camera_.lowerLeft[0] = -1.0f;
    camera_.lowerLeft[1] = -1.0f;
    camera_.lowerLeft[2] = -1.0f;
    camera_.horizontal[0] = 2.0f;
    camera_.vertical[1] = 2.0f;

    if (!createDescriptorLayout(context.device(), error) ||
        !createPipeline(context, max_ray_recursion, error) ||
        !createShaderBindingTable(context, error) ||
        !createDescriptorSet(context.device(), target, error)) {
        shutdown(context.device());
        return false;
    }
    return true;
}

void MortisPipeline::shutdown(VkDevice device) noexcept
{
    if (descriptor_pool_ != VK_NULL_HANDLE) {
        vkDestroyDescriptorPool(device, descriptor_pool_, nullptr);
        descriptor_pool_ = VK_NULL_HANDLE;
    }
    descriptor_set_ = VK_NULL_HANDLE;
    shader_binding_table_.destroy(device);
    if (pipeline_ != VK_NULL_HANDLE) {
        vkDestroyPipeline(device, pipeline_, nullptr);
        pipeline_ = VK_NULL_HANDLE;
    }
    if (pipeline_layout_ != VK_NULL_HANDLE) {
        vkDestroyPipelineLayout(device, pipeline_layout_, nullptr);
        pipeline_layout_ = VK_NULL_HANDLE;
    }
    if (descriptor_layout_ != VK_NULL_HANDLE) {
        vkDestroyDescriptorSetLayout(device, descriptor_layout_, nullptr);
        descriptor_layout_ = VK_NULL_HANDLE;
    }
    top_level_ = VK_NULL_HANDLE;
}

bool MortisPipeline::createDescriptorLayout(VkDevice device,
                                            std::string& error)
{
    VkDescriptorSetLayoutBinding bindings[2]{};
    bindings[0].binding = 0;
    bindings[0].descriptorType = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR;
    bindings[0].descriptorCount = 1;
    bindings[0].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    bindings[1].binding = 1;
    bindings[1].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    bindings[1].descriptorCount = 1;
    bindings[1].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;

    VkDescriptorSetLayoutCreateInfo layout{};
    layout.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    layout.bindingCount = 2;
    layout.pBindings = bindings;
    if (vkCreateDescriptorSetLayout(device, &layout, nullptr,
                                    &descriptor_layout_) != VK_SUCCESS) {
        error = "failed to create Mortis descriptor layout";
        return false;
    }

    VkPushConstantRange push{};
    push.stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    push.offset = 0;
    push.size = sizeof(MortisCamera);
    VkPipelineLayoutCreateInfo pipeline_layout{};
    pipeline_layout.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    pipeline_layout.setLayoutCount = 1;
    pipeline_layout.pSetLayouts = &descriptor_layout_;
    pipeline_layout.pushConstantRangeCount = 1;
    pipeline_layout.pPushConstantRanges = &push;
    if (vkCreatePipelineLayout(device, &pipeline_layout, nullptr,
                               &pipeline_layout_) != VK_SUCCESS) {
        error = "failed to create Mortis pipeline layout";
        return false;
    }
    return true;
}

bool MortisPipeline::createDescriptorSet(VkDevice device, MortisTarget& target,
                                         std::string& error)
{
    VkDescriptorPoolSize sizes[2]{};
    sizes[0].type = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR;
    sizes[0].descriptorCount = 1;
    sizes[1].type = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    sizes[1].descriptorCount = 1;
    VkDescriptorPoolCreateInfo pool{};
    pool.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    pool.maxSets = 1;
    pool.poolSizeCount = 2;
    pool.pPoolSizes = sizes;
    if (vkCreateDescriptorPool(device, &pool, nullptr, &descriptor_pool_) !=
        VK_SUCCESS) {
        error = "failed to create Mortis descriptor pool";
        return false;
    }

    VkDescriptorSetAllocateInfo allocate{};
    allocate.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    allocate.descriptorPool = descriptor_pool_;
    allocate.descriptorSetCount = 1;
    allocate.pSetLayouts = &descriptor_layout_;
    if (vkAllocateDescriptorSets(device, &allocate, &descriptor_set_) !=
        VK_SUCCESS) {
        error = "failed to allocate Mortis descriptor set";
        return false;
    }
    if (!updateDescriptor(device, target)) {
        error = "failed to update Mortis descriptor set";
        return false;
    }
    return true;
}

bool MortisPipeline::updateDescriptor(VkDevice device,
                                      const MortisTarget& target) noexcept
{
    VkWriteDescriptorSetAccelerationStructureKHR acceleration{};
    acceleration.sType =
        VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR;
    acceleration.accelerationStructureCount = 1;
    acceleration.pAccelerationStructures = &top_level_;

    VkDescriptorImageInfo image = target.descriptor();
    VkWriteDescriptorSet writes[2]{};
    writes[0].sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
    writes[0].dstSet = descriptor_set_;
    writes[0].dstBinding = 0;
    writes[0].descriptorCount = 1;
    writes[0].descriptorType = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR;
    writes[0].pNext = &acceleration;
    writes[1].sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
    writes[1].dstSet = descriptor_set_;
    writes[1].dstBinding = 1;
    writes[1].descriptorCount = 1;
    writes[1].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    writes[1].pImageInfo = &image;
    vkUpdateDescriptorSets(device, 2, writes, 0, nullptr);
    return true;
}

void MortisPipeline::updateTarget(VkDevice device,
                                  const MortisTarget& target) noexcept
{
    updateDescriptor(device, target);
}

void MortisPipeline::trace(VkCommandBuffer command,
                           VkExtent2D extent) const noexcept
{
    vkCmdBindPipeline(command, VK_PIPELINE_BIND_POINT_RAY_TRACING_KHR,
                      pipeline_);
    vkCmdBindDescriptorSets(command, VK_PIPELINE_BIND_POINT_RAY_TRACING_KHR,
                            pipeline_layout_, 0, 1, &descriptor_set_, 0,
                            nullptr);
    vkCmdPushConstants(command, pipeline_layout_,
                       VK_SHADER_STAGE_RAYGEN_BIT_KHR, 0, sizeof(MortisCamera),
                       &camera_);
    VkStridedDeviceAddressRegionKHR callable{};
    functions_.cmdTraceRays(command, &raygen_, &miss_, &hit_, &callable,
                            extent.width, extent.height, 1);
}

} // namespace tenon::mortis
