#ifdef TENON_COMPUTE
#include "context.h"

static bool pipelines(void) {
    VkPipelineLayoutCreateInfo layout = {.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
                                         .setLayoutCount = 1,
                                         .pSetLayouts = &vk.bindings};
    if (vk.CreatePipelineLayout(vk.device, &layout, NULL, &vk.layout) != VK_SUCCESS)
        return false;
    VkShaderModuleCreateInfo ci = {.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
                                   .pCode = port_kernel,
                                   .codeSize = port_kernel_bytes};
    VkShaderModule shader;
    if (vk.CreateShaderModule(vk.device, &ci, NULL, &shader) != VK_SUCCESS)
        return false;
    const char* const entry[] = {"raygen", "estimate", "resolve"};
    VkComputePipelineCreateInfo programs[3] = {0};
    for (int i = 0; i < 3; i++) {
        programs[i].sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO;
        programs[i].stage = (VkPipelineShaderStageCreateInfo){
            .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
            .stage = VK_SHADER_STAGE_COMPUTE_BIT,
            .module = shader,
            .pName = entry[i]};
        programs[i].layout = vk.layout;
    }
    VkResult result =
        vk.CreateComputePipelines(vk.device, VK_NULL_HANDLE, 3, programs, NULL, vk.pipeline);
    vk.DestroyShaderModule(vk.device, shader, NULL);
    return result == VK_SUCCESS;
}

bool compute_programs(void) {
    VkDevice d = vk.device;
    VkDescriptorSetLayoutBinding bindings[GPU_BUFFERS] = {0};
    for (int i = 0; i < GPU_BUFFERS; i++)
        bindings[i] =
            (VkDescriptorSetLayoutBinding){.binding = i,
                                           .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
                                           .descriptorCount = 1,
                                           .stageFlags = VK_SHADER_STAGE_COMPUTE_BIT};
    VkDescriptorSetLayoutCreateInfo layout = {
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        .bindingCount = GPU_BUFFERS,
        .pBindings = bindings};
    if (vk.CreateDescriptorSetLayout(d, &layout, NULL, &vk.bindings) != VK_SUCCESS)
        return false;
    VkDescriptorPoolSize size = {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, GPU_BUFFERS};
    VkDescriptorPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
                                       .maxSets = 1,
                                       .poolSizeCount = 1,
                                       .pPoolSizes = &size};
    if (vk.CreateDescriptorPool(d, &pool, NULL, &vk.pool) != VK_SUCCESS)
        return false;
    VkDescriptorSetAllocateInfo set = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
                                       .descriptorPool = vk.pool,
                                       .descriptorSetCount = 1,
                                       .pSetLayouts = &vk.bindings};
    if (vk.AllocateDescriptorSets(d, &set, &vk.set) != VK_SUCCESS)
        return false;
    VkCommandPoolCreateInfo cmds = {.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO,
                                    .queueFamilyIndex = vk.family};
    if (vk.CreateCommandPool(d, &cmds, NULL, &vk.commands) != VK_SUCCESS)
        return false;
    VkCommandBufferAllocateInfo alloc = {.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
                                         .commandPool = vk.commands,
                                         .level = VK_COMMAND_BUFFER_LEVEL_PRIMARY,
                                         .commandBufferCount = 1};
    if (vk.AllocateCommandBuffers(d, &alloc, &vk.cmd) != VK_SUCCESS)
        return false;
    VkFenceCreateInfo fence = {.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO};
    return vk.CreateFence(d, &fence, NULL, &vk.done) == VK_SUCCESS && pipelines();
}
#endif
