#include "render/VulkanOfflineDenoiser.h"

#include <array>
#include <vector>

#include "mortis/MortisShaderCompiler.h"
#include "render/VulkanContext.h"
#include "render/VulkanOfflineDenoiserShader.h"

namespace tenon::render {
namespace {

struct DenoisePushConstants {
    uint32_t extent[2];
    float blend;
    uint32_t pad;
};
static_assert(sizeof(DenoisePushConstants) == 16, "denoise push constants");

bool check(VkResult result, const char* message, std::string& error)
{
    if (result != VK_SUCCESS) {
        error = message;
        return false;
    }
    return true;
}

VkShaderModule createModule(VkDevice device, const std::vector<uint32_t>& spirv,
                            std::string& error)
{
    VkShaderModuleCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO;
    info.codeSize = spirv.size() * sizeof(uint32_t);
    info.pCode = spirv.data();
    VkShaderModule module = VK_NULL_HANDLE;
    if (vkCreateShaderModule(device, &info, nullptr, &module) != VK_SUCCESS) {
        error = "vkCreateShaderModule failed for the GPU denoiser";
    }
    return module;
}

} // namespace

bool VulkanOfflineDenoiser::createDescriptors(VkDevice device,
                                              std::string& error)
{
    std::array<VkDescriptorSetLayoutBinding, 5> bindings{};
    for (uint32_t index = 0; index < 5; ++index) {
        bindings[index].binding = index;
        bindings[index].descriptorCount = 1;
        bindings[index].stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
        bindings[index].descriptorType =
            index == 0 || index == 4
                ? VK_DESCRIPTOR_TYPE_STORAGE_IMAGE
                : VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    }
    VkDescriptorSetLayoutCreateInfo layout{};
    layout.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    layout.bindingCount = static_cast<uint32_t>(bindings.size());
    layout.pBindings = bindings.data();
    if (!check(vkCreateDescriptorSetLayout(device, &layout, nullptr,
                                           &descriptor_layout_),
               "vkCreateDescriptorSetLayout failed for the GPU denoiser",
               error)) {
        return false;
    }

    const VkDescriptorPoolSize sizes[2] = {
        {VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, 2},
        {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 3}};
    VkDescriptorPoolCreateInfo pool{};
    pool.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    pool.maxSets = 1;
    pool.poolSizeCount = 2;
    pool.pPoolSizes = sizes;
    return check(vkCreateDescriptorPool(device, &pool, nullptr,
                                        &descriptor_pool_),
                 "vkCreateDescriptorPool failed for the GPU denoiser", error);
}

bool VulkanOfflineDenoiser::createPipeline(VulkanContext& context,
                                           std::string& error)
{
    mortis::MortisShaderCompiler compiler;
    std::vector<uint32_t> spirv;
    std::string compile_error;
    if (!compiler.compile(kVulkanOfflineDenoiserShader,
                          VK_SHADER_STAGE_COMPUTE_BIT, spirv,
                          compile_error)) {
        error = "GPU denoiser shader compilation failed: " + compile_error;
        return false;
    }
    VkShaderModule module = createModule(context.device(), spirv, error);
    if (module == VK_NULL_HANDLE) {
        return false;
    }

    VkPushConstantRange range{};
    range.stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
    range.size = sizeof(DenoisePushConstants);
    VkPipelineLayoutCreateInfo layout{};
    layout.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    layout.setLayoutCount = 1;
    layout.pSetLayouts = &descriptor_layout_;
    layout.pushConstantRangeCount = 1;
    layout.pPushConstantRanges = &range;
    const bool layout_ready =
        check(vkCreatePipelineLayout(context.device(), &layout, nullptr,
                                     &pipeline_layout_),
              "vkCreatePipelineLayout failed for the GPU denoiser", error);

    VkComputePipelineCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO;
    info.stage.sType =
        VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
    info.stage.stage = VK_SHADER_STAGE_COMPUTE_BIT;
    info.stage.module = module;
    info.stage.pName = "main";
    info.layout = pipeline_layout_;
    const bool pipeline_ready =
        layout_ready &&
        check(vkCreateComputePipelines(context.device(), VK_NULL_HANDLE, 1,
                                       &info, nullptr, &pipeline_),
              "vkCreateComputePipelines failed for the GPU denoiser", error);
    vkDestroyShaderModule(context.device(), module, nullptr);
    return pipeline_ready;
}

VulkanOfflineStatus VulkanOfflineDenoiser::initialize(VulkanContext& context,
                                                       std::string& error)
{
    shutdown(context.device());
    if (!createDescriptors(context.device(), error) ||
        !createPipeline(context, error)) {
        shutdown(context.device());
        return VulkanOfflineStatus::DeviceError;
    }
    return VulkanOfflineStatus::Ok;
}

void VulkanOfflineDenoiser::shutdown(VkDevice device) noexcept
{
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
    }
    descriptor_pool_ = VK_NULL_HANDLE;
    descriptor_set_ = VK_NULL_HANDLE;
    pipeline_ = VK_NULL_HANDLE;
    pipeline_layout_ = VK_NULL_HANDLE;
    descriptor_layout_ = VK_NULL_HANDLE;
}

VulkanOfflineStatus VulkanOfflineDenoiser::record(
    VulkanContext& context, VkCommandBuffer command, VkExtent2D extent,
    VkImageView radiance, VkBuffer aov0, VkBuffer aov1, VkBuffer aov2,
    VkImageView output, std::string& error)
{
    if (pipeline_ == VK_NULL_HANDLE || extent.width == 0 ||
        extent.height == 0 || radiance == VK_NULL_HANDLE ||
        output == VK_NULL_HANDLE || aov0 == VK_NULL_HANDLE ||
        aov1 == VK_NULL_HANDLE || aov2 == VK_NULL_HANDLE) {
        error = "GPU denoiser is not ready";
        return VulkanOfflineStatus::DeviceError;
    }
    if (!check(vkResetDescriptorPool(context.device(), descriptor_pool_, 0),
               "failed to reset the GPU denoiser descriptor pool", error)) {
        return VulkanOfflineStatus::DeviceError;
    }
    VkDescriptorSetAllocateInfo allocation{};
    allocation.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO;
    allocation.descriptorPool = descriptor_pool_;
    allocation.descriptorSetCount = 1;
    allocation.pSetLayouts = &descriptor_layout_;
    if (!check(vkAllocateDescriptorSets(context.device(), &allocation,
                                        &descriptor_set_),
               "failed to allocate the GPU denoiser descriptor set", error)) {
        return VulkanOfflineStatus::DeviceError;
    }

    VkDescriptorImageInfo input{};
    input.imageView = radiance;
    input.imageLayout = VK_IMAGE_LAYOUT_GENERAL;
    VkDescriptorImageInfo result{};
    result.imageView = output;
    result.imageLayout = VK_IMAGE_LAYOUT_GENERAL;
    const VkBuffer buffers[3] = {aov0, aov1, aov2};
    VkDescriptorBufferInfo buffer_infos[3]{};
    for (uint32_t index = 0; index < 3; ++index) {
        buffer_infos[index].buffer = buffers[index];
        buffer_infos[index].range = VK_WHOLE_SIZE;
    }
    VkWriteDescriptorSet writes[5]{};
    for (VkWriteDescriptorSet& write : writes) {
        write.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET;
        write.dstSet = descriptor_set_;
        write.descriptorCount = 1;
    }
    writes[0].dstBinding = 0;
    writes[0].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    writes[0].pImageInfo = &input;
    for (uint32_t index = 0; index < 3; ++index) {
        writes[index + 1].dstBinding = index + 1;
        writes[index + 1].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
        writes[index + 1].pBufferInfo = &buffer_infos[index];
    }
    writes[4].dstBinding = 4;
    writes[4].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    writes[4].pImageInfo = &result;
    vkUpdateDescriptorSets(context.device(), 5, writes, 0, nullptr);

    const DenoisePushConstants constants{
        {extent.width, extent.height}, 0.85f, 0};
    vkCmdBindPipeline(command, VK_PIPELINE_BIND_POINT_COMPUTE, pipeline_);
    vkCmdBindDescriptorSets(command, VK_PIPELINE_BIND_POINT_COMPUTE,
                            pipeline_layout_, 0, 1, &descriptor_set_, 0,
                            nullptr);
    vkCmdPushConstants(command, pipeline_layout_, VK_SHADER_STAGE_COMPUTE_BIT,
                       0, sizeof(constants), &constants);
    vkCmdDispatch(command, (extent.width + 7u) / 8u,
                  (extent.height + 7u) / 8u, 1);
    return VulkanOfflineStatus::Ok;
}

} // namespace tenon::render
