#ifdef TENON_COMPUTE
#include "live.h"

static const VkFormat formats[LIVE_PLANES] = {[INPUT_HDR] = VK_FORMAT_R16G16B16A16_SFLOAT,
                                              [INPUT_DEPTH] = VK_FORMAT_R32_SFLOAT,
                                              [INPUT_MOTION] = VK_FORMAT_R32G32_SFLOAT,
                                              [OUTPUT_HDR] = VK_FORMAT_R16G16B16A16_SFLOAT,
                                              [INPUT_DIFFUSE] = VK_FORMAT_R16G16B16A16_SFLOAT,
                                              [INPUT_SPECULAR] = VK_FORMAT_R16G16B16A16_SFLOAT,
                                              [INPUT_NORMAL] = VK_FORMAT_R16G16B16A16_SFLOAT,
                                              [INPUT_DISTANCE] = VK_FORMAT_R32_SFLOAT,
                                              [BIAS_PLANE] = VK_FORMAT_R32_SFLOAT};

static LiveImage* plane(unsigned i) {
    return i == BIAS_PLANE ? &live.frame.bias : &live.frame.images[i];
}

bool live_allocate(LiveImage* dst, VkDeviceMemory* memory, VkFormat format, unsigned width,
                   unsigned height, bool storage) {
    VkFormatProperties props;
    vk.GetPhysicalDeviceFormatProperties(vk.gpu, format, &props);
    VkFormatFeatureFlags flags =
        VK_FORMAT_FEATURE_SAMPLED_IMAGE_BIT | (storage ? VK_FORMAT_FEATURE_STORAGE_IMAGE_BIT : 0);
    if ((props.optimalTilingFeatures & flags) != flags)
        return false;
    VkImageCreateInfo image = {
        .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
        .imageType = VK_IMAGE_TYPE_2D,
        .format = format,
        .extent = {width, height, 1},
        .mipLevels = 1,
        .arrayLayers = 1,
        .samples = VK_SAMPLE_COUNT_1_BIT,
        .usage = VK_IMAGE_USAGE_SAMPLED_BIT | (storage ? VK_IMAGE_USAGE_STORAGE_BIT : 0) |
                 VK_IMAGE_USAGE_TRANSFER_SRC_BIT | VK_IMAGE_USAGE_TRANSFER_DST_BIT};
    if (vk.CreateImage(vk.device, &image, NULL, &dst->image) != VK_SUCCESS)
        return false;
    VkMemoryRequirements req;
    vk.GetImageMemoryRequirements(vk.device, dst->image, &req);
    unsigned index = 0;
    for (; index < vk.memory.memoryTypeCount; ++index)
        if ((req.memoryTypeBits & (1u << index)) &&
            (vk.memory.memoryTypes[index].propertyFlags & VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT))
            break;
    VkMemoryAllocateInfo info = {.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
                                 .allocationSize = req.size,
                                 .memoryTypeIndex = index};
    if (index == vk.memory.memoryTypeCount ||
        vk.AllocateMemory(vk.device, &info, NULL, memory) != VK_SUCCESS ||
        vk.BindImageMemory(vk.device, dst->image, *memory, 0) != VK_SUCCESS)
        return false;
    dst->format = format;
    dst->width = width;
    dst->height = height;
    VkImageViewCreateInfo view = {.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO,
                                  .image = dst->image,
                                  .viewType = VK_IMAGE_VIEW_TYPE_2D,
                                  .format = format,
                                  .subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1}};
    return vk.CreateImageView(vk.device, &view, NULL, &dst->view) == VK_SUCCESS;
}

/** Keep the full recommended allocation while the active input rectangle shrinks. */
bool live_planes(void) {
    const LiveSettings* cfg = &live.settings;
    for (unsigned i = 0; i < LIVE_PLANES; ++i) {
        if (!neural.rr && i >= IMAGE_COUNT && i < GUIDE_COUNT)
            continue;
        unsigned w = i == OUTPUT_HDR ? cfg->output_width : cfg->width;
        unsigned h = i == OUTPUT_HDR ? cfg->output_height : cfg->height;
        if (!live_allocate(plane(i), &live.memory[i], formats[i], w, h, true))
            return false;
    }
    return true;
}

void live_free_image(LiveImage* image, VkDeviceMemory* memory) {
    if (image->view)
        vk.DestroyImageView(vk.device, image->view, NULL);
    if (image->image)
        vk.DestroyImage(vk.device, image->image, NULL);
    if (*memory)
        vk.FreeMemory(vk.device, *memory, NULL);
    *memory = VK_NULL_HANDLE;
    *image = (LiveImage){0};
}

void live_free_planes(void) {
    for (unsigned i = 0; i < LIVE_PLANES; ++i)
        live_free_image(plane(i), &live.memory[i]);
}

/** Inputs change from storage writes to sampled reads before NGX. The output
 * follows only after evaluation. Each submission finishes before reuse. */
void live_transition(bool initial, bool output) {
    VkImageMemoryBarrier barriers[LIVE_PLANES];
    unsigned count = 0;
    for (unsigned i = 0; i < LIVE_PLANES; ++i) {
        const LiveImage* image = plane(i);
        if (!image->image || (!initial && output != (i == OUTPUT_HDR)))
            continue;
        barriers[count++] = (VkImageMemoryBarrier){
            .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
            .srcAccessMask = initial ? 0 : VK_ACCESS_MEMORY_WRITE_BIT,
            .dstAccessMask = initial ? VK_ACCESS_SHADER_WRITE_BIT : VK_ACCESS_MEMORY_READ_BIT,
            .oldLayout = initial ? VK_IMAGE_LAYOUT_UNDEFINED : VK_IMAGE_LAYOUT_GENERAL,
            .newLayout =
                initial ? VK_IMAGE_LAYOUT_GENERAL : VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
            .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
            .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
            .image = image->image,
            .subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1}};
    }
    vk.CmdPipelineBarrier(vk.cmd, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                          VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, 0, 0, NULL, 0, NULL, count, barriers);
}
#endif
