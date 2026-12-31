#include "display.h"
#include "shaders.h"
#include <stdlib.h>

void display_destroy(Gpu* g, Reconstruction* r) {
    ToneMap* t = r->display;
    if (!t)
        return;
    hud_destroy(g, t);
    hud_free(&t->layers);
    screen_kernel_destroy(g->d.device, &t->kernel);
    surface_free(&g->d, &t->rgba);
    buffer_free(&g->d, &t->status);
    free(t);
    r->display = NULL;
}

void screen_kernel_destroy(VkDevice d, ScreenKernel* t) {
    vkDestroyPipeline(d, t->pipeline, NULL);
    vkDestroyPipelineLayout(d, t->layout, NULL);
    vkDestroyDescriptorPool(d, t->pool, NULL);
    vkDestroyDescriptorSetLayout(d, t->bindings, NULL);
    *t = (ScreenKernel){0};
}

static bool bindings(VkDevice d, ScreenKernel* t, unsigned count) {
    VkDescriptorSetLayoutBinding slots[4];
    for (unsigned i = 0; i < count; ++i)
        slots[i] = (VkDescriptorSetLayoutBinding){.binding = i,
                                                  .descriptorType =
                                                      i >= 2 ? VK_DESCRIPTOR_TYPE_STORAGE_BUFFER
                                                             : VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,
                                                  .descriptorCount = 1,
                                                  .stageFlags = VK_SHADER_STAGE_COMPUTE_BIT};
    VkDescriptorSetLayoutCreateInfo layout = {
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        .bindingCount = count,
        .pBindings = slots};
    VkDescriptorPoolSize sizes[] = {{VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, 2},
                                    {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, count - 2}};
    VkDescriptorPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
                                       .maxSets = 1,
                                       .poolSizeCount = 2,
                                       .pPoolSizes = sizes};
    VkDescriptorSetAllocateInfo alloc = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
                                         .descriptorSetCount = 1,
                                         .pSetLayouts = &t->bindings};
    if (vkCreateDescriptorSetLayout(d, &layout, NULL, &t->bindings) != VK_SUCCESS ||
        vkCreateDescriptorPool(d, &pool, NULL, &t->pool) != VK_SUCCESS)
        return false;
    alloc.descriptorPool = t->pool;
    return vkAllocateDescriptorSets(d, &alloc, &t->set) == VK_SUCCESS;
}

void screen_kernel_attach(VkDevice d, ScreenKernel* t, Surface* input, Surface* output,
                          Buffer* data, Buffer* mask) {
    VkDescriptorImageInfo images[] = {
        {.imageView = input->view, .imageLayout = VK_IMAGE_LAYOUT_GENERAL},
        {.imageView = output->view, .imageLayout = VK_IMAGE_LAYOUT_GENERAL}};
    unsigned count = mask ? 4 : 3;
    VkDescriptorBufferInfo buffers[2] = {{.buffer = data->buffer, .range = data->size}};
    if (mask)
        buffers[1] = (VkDescriptorBufferInfo){.buffer = mask->buffer, .range = mask->size};
    VkWriteDescriptorSet writes[4];
    for (unsigned i = 0; i < count; ++i)
        writes[i] =
            (VkWriteDescriptorSet){.sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
                                   .dstSet = t->set,
                                   .dstBinding = i,
                                   .descriptorCount = 1,
                                   .descriptorType = i >= 2 ? VK_DESCRIPTOR_TYPE_STORAGE_BUFFER
                                                            : VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,
                                   .pBufferInfo = i >= 2 ? buffers + (i - 2) : NULL,
                                   .pImageInfo = i >= 2 ? NULL : images + i};
    vkUpdateDescriptorSets(d, count, writes, 0, NULL);
}

bool screen_kernel_create(Gpu* g, ScreenKernel* t, bool hud) {
    if (!bindings(g->d.device, t, hud ? 4 : 3))
        return false;
    VkDevice d = g->d.device;
    VkPushConstantRange push = {VK_SHADER_STAGE_COMPUTE_BIT, 0, sizeof(ToneSettings)};
    VkPipelineLayoutCreateInfo layout = {.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
                                         .setLayoutCount = 1,
                                         .pSetLayouts = &t->bindings,
                                         .pushConstantRangeCount = 1,
                                         .pPushConstantRanges = &push};
    VkShaderModuleCreateInfo module = {
        .sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
        .codeSize = hud ? tenon_spv_layers_comp_size : tenon_spv_display_comp_size,
        .pCode = hud ? tenon_spv_layers_comp : tenon_spv_display_comp};
    VkShaderModule shader;
    if (vkCreatePipelineLayout(d, &layout, NULL, &t->layout) != VK_SUCCESS ||
        vkCreateShaderModule(d, &module, NULL, &shader) != VK_SUCCESS)
        return false;
    VkComputePipelineCreateInfo info = {
        .sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
        .pNext = pipeline_observe(&g->cache, 2),
        .layout = t->layout,
        .stage = {.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
                  .stage = VK_SHADER_STAGE_COMPUTE_BIT,
                  .module = shader,
                  .pName = "main"}};
    VkResult result = vkCreateComputePipelines(d, g->cache.handle, 1, &info, NULL, &t->pipeline);
    vkDestroyShaderModule(d, shader, NULL);
    if (result == VK_SUCCESS)
        pipeline_record(&g->cache, 2, 1);
    return result == VK_SUCCESS;
}

bool display_pipeline(Gpu* g, Reconstruction* r) {
    if (r->display)
        return true;
    Surface* s = &r->images[OUTPUT_HDR];
    ToneMap* t = r->display = calloc(1, sizeof(*t));
    if (!t || !screen_kernel_create(g, &t->kernel, false) ||
        !buffer_create(&g->d, &t->status, sizeof(uint32_t), VK_BUFFER_USAGE_STORAGE_BUFFER_BIT,
                       true) ||
        !surface_create(&g->d, &t->rgba, VK_FORMAT_R8G8B8A8_UNORM, 0, true, s->extent.width,
                        s->extent.height)) {
        display_destroy(g, r);
        return false;
    }
    screen_kernel_attach(g->d.device, &t->kernel, s, &t->rgba, &t->status, NULL);
    return true;
}
