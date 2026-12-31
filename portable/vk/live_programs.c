#ifdef TENON_COMPUTE
#include "live.h"

/** Keep set zero compatible with the ordinary trace pipeline. The second set is
 * private to the module and never increases resource requirements on WebGPU. */
static VkDescriptorType binding(unsigned i) {
    if (i == LIVE_STATUS)
        return VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
    if (i == OUTPUT_HDR || i == SAMPLED_DEPTH)
        return VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE;
    return VK_DESCRIPTOR_TYPE_STORAGE_IMAGE;
}

static bool used(unsigned i) {
    return i < IMAGE_COUNT || i >= GUIDE_COUNT || neural.rr;
}

static bool layouts(void) {
    VkDescriptorSetLayoutBinding slots[LIVE_STATUS + 1];
    uint32_t count = 0;
    for (unsigned i = 0; i <= LIVE_STATUS; ++i) {
        if (!used(i))
            continue;
        slots[count++] = (VkDescriptorSetLayoutBinding){.binding = i,
                                                        .descriptorCount = 1,
                                                        .descriptorType = binding(i),
                                                        .stageFlags = VK_SHADER_STAGE_COMPUTE_BIT};
    }
    VkDescriptorSetLayoutCreateInfo set = {.sType =
                                               VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
                                           .bindingCount = count,
                                           .pBindings = slots};
    if (vk.CreateDescriptorSetLayout(vk.device, &set, NULL, &live.images) != VK_SUCCESS)
        return false;
    VkDescriptorSetLayout groups[] = {vk.bindings[0], live.images};
    VkPipelineLayoutCreateInfo layout = {.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
                                         .setLayoutCount = 2,
                                         .pSetLayouts = groups};
    if (vk.CreatePipelineLayout(vk.device, &layout, NULL, &live.layout) != VK_SUCCESS)
        return false;
    VkDescriptorPoolSize sizes[] = {{VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, neural.rr ? 8 : 4},
                                    {VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE, 2},
                                    {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1}};
    VkDescriptorPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
                                       .maxSets = 1,
                                       .poolSizeCount = 3,
                                       .pPoolSizes = sizes};
    if (vk.CreateDescriptorPool(vk.device, &pool, NULL, &live.pool) != VK_SUCCESS)
        return false;
    VkDescriptorSetAllocateInfo info = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
                                        .descriptorPool = live.pool,
                                        .descriptorSetCount = 1,
                                        .pSetLayouts = &live.images};
    return vk.AllocateDescriptorSets(vk.device, &info, &live.set) == VK_SUCCESS;
}

bool live_descriptors(void) {
    VkDescriptorImageInfo images[LIVE_STATUS];
    VkDescriptorBufferInfo status = {.buffer = live.status.object, .range = sizeof(uint32_t)};
    VkWriteDescriptorSet writes[LIVE_STATUS + 1];
    uint32_t count = 0;
    for (unsigned i = 0; i <= LIVE_STATUS; ++i) {
        if (!used(i))
            continue;
        VkDescriptorType type = binding(i);
        VkWriteDescriptorSet* write = &writes[count++];
        *write = (VkWriteDescriptorSet){.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
                                        .dstSet = live.set,
                                        .dstBinding = i,
                                        .descriptorCount = 1,
                                        .descriptorType = type};
        if (i == LIVE_STATUS) {
            write->pBufferInfo = &status;
            continue;
        }
        unsigned slot = i == SAMPLED_DEPTH ? INPUT_DEPTH : i;
        const LiveImage* image = i == BIAS_PLANE ? &live.frame.bias : &live.frame.images[slot];
        images[i] =
            (VkDescriptorImageInfo){.imageView = image->view,
                                    .imageLayout = type == VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE
                                                       ? VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
                                                       : VK_IMAGE_LAYOUT_GENERAL};
        write->pImageInfo = &images[i];
    }
    vk.UpdateDescriptorSets(vk.device, count, writes, 0, NULL);
    return true;
}

bool live_programs(void) {
    if (!layouts() ||
        !storage_create(&live.status, sizeof(uint32_t), VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, false))
        return false;
    if (neural.info)
        return true;
    VkShaderModuleCreateInfo source = {.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
                                       .pCode = port_neural_kernel,
                                       .codeSize = port_neural_bytes};
    VkShaderModule shader;
    if (vk.CreateShaderModule(vk.device, &source, NULL, &shader) != VK_SUCCESS)
        return false;
    VkComputePipelineCreateInfo info[2];
    for (unsigned i = 0; i < 2; ++i) {
        info[i] = (VkComputePipelineCreateInfo){
            .sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
            .layout = live.layout,
            .stage = {.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
                      .stage = VK_SHADER_STAGE_COMPUTE_BIT,
                      .module = shader,
                      .pName = i           ? "commitLive"
                               : neural.rr ? "traceRR"
                                           : "traceSR"}};
    }
    VkPipeline programs[2] = {0};
    VkResult code = vk.CreateComputePipelines(vk.device, vk.cache.handle, 2, info, NULL, programs);
    vk.DestroyShaderModule(vk.device, shader, NULL);
    live.trace = programs[0];
    live.resolve = programs[1];
    return code == VK_SUCCESS;
}
#endif
