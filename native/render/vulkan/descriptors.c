#include "gpu.h"

bool layouts(Gpu* g) {
    VkDescriptorSetLayoutBinding bindings[6];
    for (unsigned i = 0; i < 6; ++i) {
        bindings[i] = (VkDescriptorSetLayoutBinding){
            .binding = i,
            .descriptorCount = 1,
            .descriptorType = (i || g->d.compute) ? VK_DESCRIPTOR_TYPE_STORAGE_BUFFER
                                                  : VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR,
            .stageFlags =
                g->d.compute ? VK_SHADER_STAGE_COMPUTE_BIT : VK_SHADER_STAGE_RAYGEN_BIT_KHR};
        if (!g->d.compute && (i == 1 || i == 2 || i == 5))
            bindings[i].stageFlags |= VK_SHADER_STAGE_ANY_HIT_BIT_KHR;
        if (i >= 2 && i <= 4)
            bindings[i].stageFlags |= VK_SHADER_STAGE_COMPUTE_BIT;
    }
    VkDescriptorSetLayoutCreateInfo set = {.sType =
                                               VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
                                           .bindingCount = 6,
                                           .pBindings = bindings};
    VkDevice device = g->d.device;
    if (!VK_OK(vkCreateDescriptorSetLayout(device, &set, NULL, &g->layout)))
        return false;
    VkPushConstantRange push = {.stageFlags =
                                    VK_SHADER_STAGE_RAYGEN_BIT_KHR | VK_SHADER_STAGE_COMPUTE_BIT,
                                .size = 4 * sizeof(uint32_t)};
    if (g->d.compute)
        push.stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
    VkPipelineLayoutCreateInfo layout = {.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
                                         .setLayoutCount = 1,
                                         .pSetLayouts = &g->layout,
                                         .pushConstantRangeCount = 1,
                                         .pPushConstantRanges = &push};
    if (!VK_OK(vkCreatePipelineLayout(device, &layout, NULL, &g->pipeline_layout)))
        return false;

    VkDescriptorPoolSize sizes[] = {{VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR, 1},
                                    {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 5}};
    VkDescriptorPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
                                       .maxSets = 1,
                                       .poolSizeCount = 2,
                                       .pPoolSizes = sizes};
    if (g->d.compute) {
        sizes[0] = (VkDescriptorPoolSize){VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 6};
        pool.poolSizeCount = 1;
    }
    if (!VK_OK(vkCreateDescriptorPool(device, &pool, NULL, &g->descriptors)))
        return false;
    VkDescriptorSetAllocateInfo alloc = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
                                         .descriptorPool = g->descriptors,
                                         .descriptorSetCount = 1,
                                         .pSetLayouts = &g->layout};
    return VK_OK(vkAllocateDescriptorSets(device, &alloc, &g->set));
}

void descriptors_update(Gpu* g) {
    VkWriteDescriptorSetAccelerationStructureKHR accel = {
        .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET_ACCELERATION_STRUCTURE_KHR,
        .accelerationStructureCount = 1,
        .pAccelerationStructures = &g->tlas.handle};
    VkWriteDescriptorSet writes[6] = {
        {.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
         .pNext = &accel,
         .dstSet = g->set,
         .descriptorCount = 1,
         .descriptorType = VK_DESCRIPTOR_TYPE_ACCELERATION_STRUCTURE_KHR}};
    Buffer* buffers[] = {&g->vertices, &g->scene, &g->pixels, &g->filtered, &g->texels};
    VkDescriptorBufferInfo info[5];
    for (unsigned i = 0; i < 5; ++i) {
        info[i] = (VkDescriptorBufferInfo){buffers[i]->buffer, 0, buffers[i]->size};
        writes[i + 1] = (VkWriteDescriptorSet){.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
                                               .dstSet = g->set,
                                               .dstBinding = i + 1,
                                               .descriptorCount = 1,
                                               .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
                                               .pBufferInfo = &info[i]};
    }
    VkDescriptorBufferInfo tree = {g->nodes.buffer, 0, g->nodes.size};
    if (g->d.compute) {
        writes[0].pNext = NULL;
        writes[0].descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER;
        writes[0].pBufferInfo = &tree;
    }
    vkUpdateDescriptorSets(g->d.device, 6, writes, 0, NULL);
}
