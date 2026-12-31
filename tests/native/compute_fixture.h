#ifndef TENON_COMPUTE_FIXTURE_H
#define TENON_COMPUTE_FIXTURE_H
#include "render/vulkan/reconstruction.h"

extern const uint32_t tenon_spv_fixture[];
extern const size_t tenon_spv_fixture_size;

typedef struct {
    VkDescriptorPool pool;
    VkDescriptorSetLayout layout;
    VkPipelineLayout pipeline_layout;
    VkShaderModule shader;
    VkPipeline pipeline;
    VkDescriptorSet set;
} Test;

static bool prepare_shader(VkDevice d, Test* t, Surface* images, uint32_t count, uint32_t output,
                           const uint32_t* code, size_t size) {
    if (!count || count > GUIDE_COUNT || output >= count)
        return false;
    VkDescriptorSetLayoutBinding bindings[GUIDE_COUNT] = {0};
    for (unsigned i = 0; i < count; ++i) {
        bindings[i].binding = i;
        bindings[i].descriptorCount = 1;
        bindings[i].stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
        bindings[i].descriptorType =
            i == output ? VK_DESCRIPTOR_TYPE_STORAGE_IMAGE : VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE;
    }
    VkDescriptorSetLayoutCreateInfo layout = {
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        .bindingCount = count,
        .pBindings = bindings};
    if (!VK_OK(vkCreateDescriptorSetLayout(d, &layout, NULL, &t->layout)))
        return false;
    VkDescriptorPoolSize sizes[] = {{VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, 1},
                                    {VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE, count - 1}};
    VkDescriptorPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
                                       .maxSets = 1,
                                       .poolSizeCount = 2,
                                       .pPoolSizes = sizes};
    if (!VK_OK(vkCreateDescriptorPool(d, &pool, NULL, &t->pool)))
        return false;
    VkDescriptorSetAllocateInfo alloc = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
                                         .descriptorPool = t->pool,
                                         .descriptorSetCount = 1,
                                         .pSetLayouts = &t->layout};
    if (!VK_OK(vkAllocateDescriptorSets(d, &alloc, &t->set)))
        return false;
    for (unsigned i = 0; i < count; ++i) {
        VkDescriptorImageInfo info = {.imageView = images[i].view,
                                      .imageLayout =
                                          i == output ? VK_IMAGE_LAYOUT_GENERAL
                                                      : VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
        VkWriteDescriptorSet write = {.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
                                      .dstSet = t->set,
                                      .dstBinding = i,
                                      .descriptorCount = 1,
                                      .descriptorType = bindings[i].descriptorType,
                                      .pImageInfo = &info};
        vkUpdateDescriptorSets(d, 1, &write, 0, NULL);
    }
    VkPipelineLayoutCreateInfo pl = {.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
                                     .setLayoutCount = 1,
                                     .pSetLayouts = &t->layout};
    VkShaderModuleCreateInfo module = {
        .sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO, .pCode = code, .codeSize = size};
    if (!VK_OK(vkCreatePipelineLayout(d, &pl, NULL, &t->pipeline_layout)) ||
        !VK_OK(vkCreateShaderModule(d, &module, NULL, &t->shader)))
        return false;
    VkComputePipelineCreateInfo compute = {
        .sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
        .stage = {.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
                  .stage = VK_SHADER_STAGE_COMPUTE_BIT,
                  .module = t->shader,
                  .pName = "main"},
        .layout = t->pipeline_layout};
    return VK_OK(vkCreateComputePipelines(d, VK_NULL_HANDLE, 1, &compute, NULL, &t->pipeline));
}

static bool prepare(VkDevice d, Test* t, Surface* images, uint32_t count, uint32_t output) {
    return prepare_shader(d, t, images, count, output, tenon_spv_fixture, tenon_spv_fixture_size);
}

static void dispatch(Gpu* g, Test* t, uint32_t width, uint32_t height) {
    vkCmdBindPipeline(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, t->pipeline);
    vkCmdBindDescriptorSets(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, t->pipeline_layout, 0, 1,
                            &t->set, 0, NULL);
    vkCmdDispatch(g->cmd, width, height, 1);
}

static void release(VkDevice d, Test* t) {
    vkDestroyPipeline(d, t->pipeline, NULL);
    vkDestroyShaderModule(d, t->shader, NULL);
    vkDestroyPipelineLayout(d, t->pipeline_layout, NULL);
    vkDestroyDescriptorPool(d, t->pool, NULL);
    vkDestroyDescriptorSetLayout(d, t->layout, NULL);
}
#endif
