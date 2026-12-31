#include "gpu.h"
#include <stdlib.h>
#include <string.h>
#include "shaders.h"

static bool binding_table(Gpu* g) {
    Device* d = &g->d;
    const size_t size = d->rt.shaderGroupHandleSize;
    const size_t base = d->rt.shaderGroupBaseAlignment;
    const size_t stride = align_up(size, d->rt.shaderGroupHandleAlignment);
    const size_t spacing = align_up(stride, base);
    if (stride > d->rt.maxShaderGroupStride ||
        !buffer_create(d, &g->sbt, 3 * spacing + base,
                       VK_BUFFER_USAGE_SHADER_BINDING_TABLE_BIT_KHR |
                           VK_BUFFER_USAGE_SHADER_DEVICE_ADDRESS_BIT,
                       true))
        return false;
    uint8_t* handles = malloc(3 * size);
    if (!handles)
        return false;
    bool ok = VK_OK(
        d->vkGetRayTracingShaderGroupHandlesKHR(d->device, g->pipeline, 0, 3, 3 * size, handles));
    if (ok) {
        VkDeviceAddress address = align_up(g->sbt.address, base);
        for (unsigned i = 0; i < 3; ++i, address += spacing) {
            g->regions[i] = (VkStridedDeviceAddressRegionKHR){address, stride, stride};
            memcpy((uint8_t*)g->sbt.mapped + (address - g->sbt.address), handles + i * size, size);
        }
        ok = buffer_sync(d, &g->sbt, false);
    }
    free(handles);
    return ok;
}

static bool create_pipelines(Gpu* g, VkPipelineShaderStageCreateInfo stages[5]) {
    const void* trace_info = pipeline_observe(&g->cache, 0);
    const void* filter_info = pipeline_observe(&g->cache, 1);
    VkPipelineCache cache = g->cache.handle;
    if (g->d.compute) {
        VkComputePipelineCreateInfo info = {.sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
                                            .layout = g->pipeline_layout,
                                            .pNext = trace_info,
                                            .stage = stages[0]};
        if (!VK_OK(vkCreateComputePipelines(g->d.device, cache, 1, &info, NULL, &g->pipeline)))
            return false;
        info.stage = stages[4];
        info.pNext = filter_info;
        return VK_OK(vkCreateComputePipelines(g->d.device, cache, 1, &info, NULL, &g->filter));
    }
    VkRayTracingShaderGroupCreateInfoKHR groups[3];
    for (uint32_t i = 0; i < 3; ++i) {
        groups[i] = (VkRayTracingShaderGroupCreateInfoKHR){
            .sType = VK_STRUCTURE_TYPE_RAY_TRACING_SHADER_GROUP_CREATE_INFO_KHR,
            .type = i == 2 ? VK_RAY_TRACING_SHADER_GROUP_TYPE_TRIANGLES_HIT_GROUP_KHR
                           : VK_RAY_TRACING_SHADER_GROUP_TYPE_GENERAL_KHR,
            .generalShader = i == 2 ? VK_SHADER_UNUSED_KHR : i,
            .closestHitShader = i == 2 ? i : VK_SHADER_UNUSED_KHR,
            .anyHitShader = i == 2 ? 3 : VK_SHADER_UNUSED_KHR,
            .intersectionShader = VK_SHADER_UNUSED_KHR};
    }
    /** The path loop is in raygen. Hit and miss programs never trace recursively. */
    VkRayTracingPipelineCreateInfoKHR pipeline = {
        .sType = VK_STRUCTURE_TYPE_RAY_TRACING_PIPELINE_CREATE_INFO_KHR,
        .pNext = trace_info,
        .stageCount = 4,
        .pStages = stages,
        .groupCount = 3,
        .pGroups = groups,
        .layout = g->pipeline_layout,
        .maxPipelineRayRecursionDepth = 1};
    VkComputePipelineCreateInfo filter = {.sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
                                          .layout = g->pipeline_layout,
                                          .pNext = filter_info,
                                          .stage = stages[4]};
    return VK_OK(g->d.vkCreateRayTracingPipelinesKHR(g->d.device, VK_NULL_HANDLE, cache, 1,
                                                     &pipeline, NULL, &g->pipeline)) &&
           VK_OK(vkCreateComputePipelines(g->d.device, cache, 1, &filter, NULL, &g->filter));
}

bool pipeline_create(Gpu* g) {
    if (!layouts(g))
        return false;
    VkShaderStageFlagBits kinds[] = {VK_SHADER_STAGE_RAYGEN_BIT_KHR, VK_SHADER_STAGE_MISS_BIT_KHR,
                                     VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR,
                                     VK_SHADER_STAGE_ANY_HIT_BIT_KHR, VK_SHADER_STAGE_COMPUTE_BIT};
    const uint32_t* codes[] = {tenon_spv_path_rgen, tenon_spv_path_rmiss, tenon_spv_path_rchit,
                               tenon_spv_path_rahit, tenon_spv_denoise_comp};
    size_t sizes[] = {tenon_spv_path_rgen_size, tenon_spv_path_rmiss_size,
                      tenon_spv_path_rchit_size, tenon_spv_path_rahit_size,
                      tenon_spv_denoise_comp_size};
    if (g->d.compute) {
        kinds[0] = VK_SHADER_STAGE_COMPUTE_BIT;
        codes[0] = tenon_spv_path_comp;
        sizes[0] = tenon_spv_path_comp_size;
    }
    VkPipelineShaderStageCreateInfo stages[5] = {0};
    uint64_t digest = pipeline_digest(0, tenon_spv_display_comp, tenon_spv_display_comp_size);
    digest = pipeline_digest(digest, tenon_spv_layers_comp, tenon_spv_layers_comp_size);
    bool ok = false;
    for (int i = 0; i < 5; ++i) {
        if (g->d.compute && (i >= 1 && i <= 3))
            continue;
        digest = pipeline_digest(digest, codes[i], sizes[i]);
        VkShaderModuleCreateInfo shader = {.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
                                           .pCode = codes[i],
                                           .codeSize = sizes[i]};
        stages[i] = (VkPipelineShaderStageCreateInfo){
            .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
            .pName = "main",
            .stage = kinds[i]};
        if (!VK_OK(vkCreateShaderModule(g->d.device, &shader, NULL, &stages[i].module)))
            goto done;
    }
    PipelineApi api = {vkCreatePipelineCache, vkDestroyPipelineCache, vkGetPipelineCacheData};
    pipeline_cache_open(&g->cache, api, g->d.device, &g->d.properties,
                        g->d.compute ? "compute" : "ray", g->d.creation_feedback, digest);
    ok = create_pipelines(g, stages) && (g->d.compute || binding_table(g));
    if (ok)
        pipeline_record(&g->cache, 0, 2);
done:
    for (int i = 0; i < 5; ++i)
        vkDestroyShaderModule(g->d.device, stages[i].module, NULL);
    return ok;
}

void pipeline_destroy(Gpu* g) {
    VkDevice d = g->d.device;
    buffer_free(&g->d, &g->sbt);
    vkDestroyPipeline(d, g->filter, NULL);
    vkDestroyPipeline(d, g->pipeline, NULL);
    vkDestroyDescriptorPool(d, g->descriptors, NULL);
    vkDestroyPipelineLayout(d, g->pipeline_layout, NULL);
    pipeline_cache_close(&g->cache);
    vkDestroyDescriptorSetLayout(d, g->layout, NULL);
}
