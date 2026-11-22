#include "mortis/MortisPipeline.h"

#include <algorithm>
#include <vector>

#include "mortis/MortisShaderCompiler.h"
#include "mortis/MortisShaders.h"
#include "render/VulkanContext.h"

namespace tenon::mortis {
namespace {

VkShaderModule createShaderModule(VkDevice device,
                                  const std::vector<uint32_t>& spirv)
{
    VkShaderModuleCreateInfo info{};
    info.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO;
    info.codeSize = spirv.size() * sizeof(uint32_t);
    info.pCode = spirv.data();
    VkShaderModule module = VK_NULL_HANDLE;
    if (vkCreateShaderModule(device, &info, nullptr, &module) != VK_SUCCESS) {
        return VK_NULL_HANDLE;
    }
    return module;
}

} // namespace

bool MortisPipeline::createPipeline(VulkanContext& context,
                                    uint32_t max_ray_recursion,
                                    std::string& error)
{
    MortisShaderCompiler compiler;
    std::vector<uint32_t> raygen;
    std::vector<uint32_t> miss;
    std::vector<uint32_t> closest_hit;
    if (!compiler.compile(kMortisRayGenShader, VK_SHADER_STAGE_RAYGEN_BIT_KHR,
                          raygen, error) ||
        !compiler.compile(kMortisMissShader, VK_SHADER_STAGE_MISS_BIT_KHR, miss,
                          error) ||
        !compiler.compile(kMortisClosestHitShader,
                          VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR, closest_hit,
                          error)) {
        return false;
    }

    VkShaderModule modules[3] = {
        createShaderModule(context.device(), raygen),
        createShaderModule(context.device(), miss),
        createShaderModule(context.device(), closest_hit)};
    if (modules[0] == VK_NULL_HANDLE || modules[1] == VK_NULL_HANDLE ||
        modules[2] == VK_NULL_HANDLE) {
        for (VkShaderModule module : modules) {
            if (module != VK_NULL_HANDLE) {
                vkDestroyShaderModule(context.device(), module, nullptr);
            }
        }
        error = "failed to create ray tracing shader modules";
        return false;
    }

    VkPipelineShaderStageCreateInfo stages[3]{};
    const VkShaderStageFlagBits stage_flags[3] = {
        VK_SHADER_STAGE_RAYGEN_BIT_KHR, VK_SHADER_STAGE_MISS_BIT_KHR,
        VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR};
    for (int index = 0; index < 3; ++index) {
        stages[index].sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO;
        stages[index].stage = stage_flags[index];
        stages[index].module = modules[index];
        stages[index].pName = "main";
    }

    VkRayTracingShaderGroupCreateInfoKHR groups[3]{};
    for (VkRayTracingShaderGroupCreateInfoKHR& group : groups) {
        group.sType = VK_STRUCTURE_TYPE_RAY_TRACING_SHADER_GROUP_CREATE_INFO_KHR;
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

    const VkPhysicalDeviceRayTracingPipelinePropertiesKHR& properties =
        context.rayTracingProperties();
    const uint32_t recursion =
        std::clamp<uint32_t>(max_ray_recursion == 0 ? 1 : max_ray_recursion, 1,
                             properties.maxRayRecursionDepth);
    VkRayTracingPipelineCreateInfoKHR info{};
    info.sType = VK_STRUCTURE_TYPE_RAY_TRACING_PIPELINE_CREATE_INFO_KHR;
    info.stageCount = 3;
    info.pStages = stages;
    info.groupCount = 3;
    info.pGroups = groups;
    info.maxPipelineRayRecursionDepth = recursion;
    info.layout = pipeline_layout_;
    const VkResult result = context.rayTracingFunctions().createPipelines(
        context.device(), VK_NULL_HANDLE, VK_NULL_HANDLE, 1, &info, nullptr,
        &pipeline_);

    for (VkShaderModule module : modules) {
        vkDestroyShaderModule(context.device(), module, nullptr);
    }
    if (result != VK_SUCCESS) {
        error = "vkCreateRayTracingPipelinesKHR failed";
        return false;
    }
    return true;
}

} // namespace tenon::mortis
