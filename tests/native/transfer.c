#include "render/vulkan/reconstruction.h"
#include <math.h>

extern const uint32_t tenon_spv_transfer[];
extern const size_t tenon_spv_transfer_size;

typedef struct {
    VkDescriptorPool pool;
    VkDescriptorSetLayout layout;
    VkPipelineLayout pipeline_layout;
    VkShaderModule shader;
    VkPipeline pipeline;
    VkDescriptorSet set;
} Test;

static bool prepare(VkDevice d, Test* t, Reconstruction* r) {
    VkDescriptorSetLayoutBinding bindings[IMAGE_COUNT] = {0};
    for (unsigned i = 0; i < IMAGE_COUNT; ++i) {
        bindings[i].binding = i;
        bindings[i].descriptorCount = 1;
        bindings[i].stageFlags = VK_SHADER_STAGE_COMPUTE_BIT;
        bindings[i].descriptorType =
            i == OUTPUT_HDR ? VK_DESCRIPTOR_TYPE_STORAGE_IMAGE : VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE;
    }
    VkDescriptorSetLayoutCreateInfo layout = {
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        .bindingCount = IMAGE_COUNT,
        .pBindings = bindings};
    if (!VK_OK(vkCreateDescriptorSetLayout(d, &layout, NULL, &t->layout)))
        return false;
    VkDescriptorPoolSize sizes[] = {{VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, 1},
                                    {VK_DESCRIPTOR_TYPE_SAMPLED_IMAGE, 3}};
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
    for (unsigned i = 0; i < IMAGE_COUNT; ++i) {
        VkDescriptorImageInfo info = {
            .imageView = r->images[i].view,
            .imageLayout = i == OUTPUT_HDR ? VK_IMAGE_LAYOUT_GENERAL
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
    VkShaderModuleCreateInfo module = {.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
                                       .pCode = tenon_spv_transfer,
                                       .codeSize = tenon_spv_transfer_size};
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

static bool check(Gpu* g, Frame* f, Reconstruction* r, Test* t, int step) {
    f->scene.current.origin.w = step % 2;
    f->resolved_written = 0;
    for (int i = 0; i < 15; i++) {
        f->pixels[i].color_depth = (Vec4){i + 1.25f + step, 0, 0, i};
        f->pixels[i].motion_id = (Vec4){-i * 0.5f, step - i, 17, 0};
    }
    if (!reconstruction_begin(g, r, f))
        return false;
    vkCmdBindPipeline(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, t->pipeline);
    vkCmdBindDescriptorSets(g->cmd, VK_PIPELINE_BIND_POINT_COMPUTE, t->pipeline_layout, 0, 1,
                            &t->set, 0, NULL);
    vkCmdDispatch(g->cmd, 10, 6, 1);
    if (!reconstruction_end(g, r, f) || f->resolved_written != 60)
        return false;
    for (int y = 0; y < 6; y++) {
        for (int x = 0; x < 10; x++) {
            int i = x / 2 + y / 2 * 5;
            Vec4 v = f->resolved[x + y * 10];
            float z = i < 1 || i >= 11 ? 1 : (i - 1) * 0.1f * (step % 2 ? 1 : 11.0f / i);
            if (v.x != i + 1.25f + step || fabsf(v.y - z) > 1e-6f || v.z != -i * 0.5f ||
                v.w != step - i)
                return false;
        }
    }
    return true;
}

int main(void) {
    int status = 0;
    Gpu* g = gpu_create(-1, false, true, false, &status);
    if (!g)
        return status < 0 ? 1 : 77;
    VkDevice d = g->d.device;
    Pixel film[15] = {0};
    Vec4 output[60] = {0};
    Frame frame = {.pixels = film,
                   .pixel_count = 15,
                   .scene = {.width = 5, .height = 3},
                   .resolved = output,
                   .resolved_count = 60,
                   .resolved_width = 10,
                   .resolved_height = 6};
    frame.scene.current.lens = (Vec4){0, 0, 1, 11};
    Reconstruction r = {0};
    Test t = {0};
    bool success = reconstruction_create(g, &r, &frame) && prepare(d, &t, &r);
    for (int i = 0; i < 4 && success; i++)
        success = check(g, &frame, &r, &t, i);
    vkDestroyPipeline(d, t.pipeline, NULL);
    vkDestroyShaderModule(d, t.shader, NULL);
    vkDestroyPipelineLayout(d, t.pipeline_layout, NULL);
    vkDestroyDescriptorPool(d, t.pool, NULL);
    vkDestroyDescriptorSetLayout(d, t.layout, NULL);
    reconstruction_free(g, &r);
    gpu_destroy(g);
    return success ? 0 : 1;
}
