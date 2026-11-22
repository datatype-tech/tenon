#include "render/VulkanOfflinePipeline.h"

#include <vector>

#include "mortis/MortisShaderCompiler.h"
#include "render/VulkanContext.h"
#include "render/VulkanOfflineShaders.h"

namespace tenon::render {
namespace {

VkShaderModule createModule(VkDevice device, const std::vector<uint32_t>& spirv,
                            std::string& error)
{
    VkShaderModuleCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO;
    info.codeSize = spirv.size() * sizeof(uint32_t);
    info.pCode = spirv.data();
    VkShaderModule module = VK_NULL_HANDLE;
    if (vkCreateShaderModule(device, &info, nullptr, &module) != VK_SUCCESS) {
        error = "vkCreateShaderModule failed";
        return VK_NULL_HANDLE;
    }
    return module;
}

void destroyModules(VkDevice device, VkShaderModule (&modules)[3]) noexcept
{
    for (VkShaderModule& module : modules) {
        if (module != VK_NULL_HANDLE) {
            vkDestroyShaderModule(device, module, nullptr);
            module = VK_NULL_HANDLE;
        }
    }
}

} // namespace

bool VulkanOfflinePipeline::createDescriptorLayout(VkDevice device,
                                                   std::string& error)
{
    VkDescriptorSetLayoutBinding bindings[15]{};
    bindings[0].binding = 0;
    bindings[0].descriptorType = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR;
    bindings[0].descriptorCount = 1;
    bindings[0].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    bindings[1].binding = 1;
    bindings[1].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    bindings[1].descriptorCount = 1;
    bindings[1].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    for (uint32_t binding = 2; binding <= 5; ++binding) {
        bindings[binding].binding = binding;
        bindings[binding].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
        bindings[binding].descriptorCount = 1;
        bindings[binding].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR |
                                       VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR;
    }
    bindings[6].binding = 6;
    bindings[6].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    bindings[6].descriptorCount = 1;
    bindings[6].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    bindings[7].binding = 7;
    bindings[7].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    bindings[7].descriptorCount = 1;
    bindings[7].stageFlags = VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR;
    for (uint32_t binding = 8; binding <= 13; ++binding) {
        bindings[binding].binding = binding;
        bindings[binding].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
        bindings[binding].descriptorCount = 1;
        bindings[binding].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    }

    bindings[14].binding = 14;
    bindings[14].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    bindings[14].descriptorCount = 1;
    bindings[14].stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    VkDescriptorSetLayoutCreateInfo layout{};
    layout.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO;
    layout.bindingCount = 15;
    layout.pBindings = bindings;
    if (vkCreateDescriptorSetLayout(device, &layout, nullptr,
                                    &descriptor_layout_) != VK_SUCCESS) {
        error = "failed to create the offline descriptor set layout";
        return false;
    }

    VkPushConstantRange push{};
    push.stageFlags = VK_SHADER_STAGE_RAYGEN_BIT_KHR;
    push.offset = 0;
    push.size = static_cast<uint32_t>(sizeof(VulkanOfflinePushConstants));
    VkPipelineLayoutCreateInfo pipeline_layout{};
    pipeline_layout.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO;
    pipeline_layout.setLayoutCount = 1;
    pipeline_layout.pSetLayouts = &descriptor_layout_;
    pipeline_layout.pushConstantRangeCount = 1;
    pipeline_layout.pPushConstantRanges = &push;
    if (vkCreatePipelineLayout(device, &pipeline_layout, nullptr,
                               &pipeline_layout_) != VK_SUCCESS) {
        error = "failed to create the offline pipeline layout";
        return false;
    }

    VkDescriptorPoolSize sizes[3]{};
    sizes[0].type = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR;
    sizes[0].descriptorCount = 1;
    sizes[1].type = VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
    sizes[1].descriptorCount = 2;
    sizes[2].type = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    sizes[2].descriptorCount = 12;
    VkDescriptorPoolCreateInfo pool{};
    pool.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO;
    pool.maxSets = 1;
    pool.poolSizeCount = 3;
    pool.pPoolSizes = sizes;
    if (vkCreateDescriptorPool(device, &pool, nullptr, &descriptor_pool_) !=
        VK_SUCCESS) {
        error = "failed to create the offline descriptor pool";
        return false;
    }
    return true;
}

bool VulkanOfflinePipeline::createPipeline(VulkanContext& context,
                                           std::string& error)
{
    struct StageSource {
        std::string source;
        VkShaderStageFlagBits stage;
        const char* label;
    };
    const StageSource sources[3] = {
        {buildVulkanOfflineRayGenShader(), VK_SHADER_STAGE_RAYGEN_BIT_KHR,
         "ray generation"},
        {buildVulkanOfflineShader(kVulkanOfflineMissBindings,
                                  kVulkanOfflineMissBody),
         VK_SHADER_STAGE_MISS_BIT_KHR, "miss"},
        {buildVulkanOfflineShader(kVulkanOfflineClosestHitBindings,
                                  kVulkanOfflineClosestHitBody),
         VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR, "closest hit"}};

    mortis::MortisShaderCompiler compiler;
    VkShaderModule modules[3]{};
    for (uint32_t index = 0; index < 3; ++index) {
        std::vector<uint32_t> spirv;
        std::string compile_error;
        if (!compiler.compile(sources[index].source.c_str(),
                              sources[index].stage,
                              spirv, compile_error)) {
            error = std::string("offline ") + sources[index].label +
                    " shader compilation failed: " + compile_error;
            destroyModules(context.device(), modules);
            return false;
        }
        modules[index] = createModule(context.device(), spirv, error);
        if (modules[index] == VK_NULL_HANDLE) {
            destroyModules(context.device(), modules);
            return false;
        }
    }

    VkPipelineShaderStageCreateInfo stages[3]{};
    for (uint32_t index = 0; index < 3; ++index) {
        stages[index].sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
        stages[index].stage = sources[index].stage;
        stages[index].module = modules[index];
        stages[index].pName = "main";
    }
    VkRayTracingShaderGroupCreateInfoKHR groups[3]{};
    for (VkRayTracingShaderGroupCreateInfoKHR& group : groups) {
        group.sType =
            VK_STRUCTURE_TYPE_RAY_TRACING_SHADER_GROUP_CREATE_INFO_KHR;
        group.generalShader = VK_SHADER_UNUSED_KHR;
        group.closestHitShader = VK_SHADER_UNUSED_KHR;
        group.anyHitShader = VK_SHADER_UNUSED_KHR;
        group.intersectionShader = VK_SHADER_UNUSED_KHR;
    }
    groups[0].type = VK_RAY_TRACING_SHADER_GROUP_TYPE_GENERAL_KHR;
    groups[0].generalShader = 0;
    groups[1].type = VK_RAY_TRACING_SHADER_GROUP_TYPE_GENERAL_KHR;
    groups[1].generalShader = 1;
    groups[2].type = VK_RAY_TRACING_SHADER_GROUP_TYPE_TRIANGLES_HIT_GROUP_KHR;
    groups[2].closestHitShader = 2;

    VkRayTracingPipelineCreateInfoKHR info{};
    info.sType = VK_STRUCTURE_TYPE_RAY_TRACING_PIPELINE_CREATE_INFO_KHR;
    info.stageCount = 3;
    info.pStages = stages;
    info.groupCount = 3;
    info.pGroups = groups;
    info.maxPipelineRayRecursionDepth = 1;
    info.layout = pipeline_layout_;
    const VkResult result = functions_.createPipelines(
        context.device(), VK_NULL_HANDLE, VK_NULL_HANDLE, 1, &info, nullptr,
        &pipeline_);
    destroyModules(context.device(), modules);
    if (result != VK_SUCCESS) {
        error = "vkCreateRayTracingPipelinesKHR failed for the offline pipeline";
        return false;
    }
    return true;
}

} // namespace tenon::render
