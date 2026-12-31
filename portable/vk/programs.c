#ifdef TENON_COMPUTE
#include "context.h"
#include "neural.h"

static bool pipelines(int first, int end) {
    VkShaderModuleCreateInfo ci = {.sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
                                   .pCode = port_kernel,
                                   .codeSize = port_kernel_bytes};
    VkShaderModule shader;
    if (vk.CreateShaderModule(vk.device, &ci, NULL, &shader) != VK_SUCCESS)
        return false;
    const char* const entry[] = {"raygen", "estimate",  "denoise", "resolve",
                                 "expose", "condition", "refine",  "develop"};
    VkComputePipelineCreateInfo programs[PROGRAMS] = {0};
    for (int i = first; i < end; i++) {
        programs[i].sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO;
        programs[i].pNext = pipeline_observe(&vk.cache, i);
        programs[i].stage = (VkPipelineShaderStageCreateInfo){
            .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
            .stage = VK_SHADER_STAGE_COMPUTE_BIT,
            .module = shader,
            .pName = entry[i]};
        programs[i].layout = vk.layout[i >= 2 && i < EXPOSE];
    }
    VkResult result = vk.CreateComputePipelines(vk.device, vk.cache.handle, end - first,
                                                programs + first, NULL, vk.pipeline + first);
    vk.DestroyShaderModule(vk.device, shader, NULL);
    if (result == VK_SUCCESS) {
        pipeline_record(&vk.cache, first, end - first);
        return true;
    }
    for (int i = first; i < end; ++i)
        if (vk.pipeline[i]) {
            vk.DestroyPipeline(vk.device, vk.pipeline[i], NULL);
            vk.pipeline[i] = VK_NULL_HANDLE;
        }
    return false;
}

/** Do not stall the first playable frame on the offline camera pipelines. */
bool compute_lenses(void) {
    return vk.pipeline[EXPOSE] || pipelines(EXPOSE, PROGRAMS);
}

/** A reconstruction session only needs the ordinary sampler to inspect AOVs. */
bool compute_debug_views(void) {
    return vk.pipeline[0] || pipelines(0, 3);
}

/** Trace binds the six inputs, film and output. Post only reads the frame
 * constants and uses the two output views plus an optional lens buffer. */
static bool create_layout(unsigned post) {
    static const unsigned lens[4] = {0, 6, 7, 8};
    unsigned count = post ? 4 : GPU_BUFFERS;
    VkDescriptorSetLayoutBinding bindings[GPU_BUFFERS] = {0};
    for (unsigned i = 0; i < count; i++)
        bindings[i] =
            (VkDescriptorSetLayoutBinding){.binding = post ? lens[i] : i,
                                           .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
                                           .descriptorCount = 1,
                                           .stageFlags = VK_SHADER_STAGE_COMPUTE_BIT};
    VkDescriptorSetLayoutCreateInfo info = {.sType =
                                                VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
                                            .bindingCount = count,
                                            .pBindings = bindings};
    if (vk.CreateDescriptorSetLayout(vk.device, &info, NULL, &vk.bindings[post]) != VK_SUCCESS)
        return false;
    VkPipelineLayoutCreateInfo layout = {.sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
                                         .setLayoutCount = 1,
                                         .pSetLayouts = &vk.bindings[post]};
    return vk.CreatePipelineLayout(vk.device, &layout, NULL, &vk.layout[post]) == VK_SUCCESS;
}

bool compute_programs(void) {
    VkDevice d = vk.device;
    if (!create_layout(0) || !create_layout(1))
        return false;
    VkDescriptorPoolSize size = {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, GPU_BUFFERS + 4};
    VkDescriptorPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
                                       .maxSets = 2,
                                       .poolSizeCount = 1,
                                       .pPoolSizes = &size};
    if (vk.CreateDescriptorPool(d, &pool, NULL, &vk.pool) != VK_SUCCESS)
        return false;
    VkDescriptorSetAllocateInfo set = {.sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
                                       .descriptorPool = vk.pool,
                                       .descriptorSetCount = 2,
                                       .pSetLayouts = vk.bindings};
    if (vk.AllocateDescriptorSets(d, &set, vk.set) != VK_SUCCESS)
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
    return vk.CreateFence(d, &fence, NULL, &vk.done) == VK_SUCCESS &&
           (neural.info || pipelines(neural.active ? 3 : 0, EXPOSE));
}
#endif
