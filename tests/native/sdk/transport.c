/** Test-only Vulkan data recorder. It copies the actual guides to a readable
 * staging buffer and blits HDR for post-processing. It never runs NVIDIA code. */
#include <vulkan/vulkan.h>
#include "render/ngx/live.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static LiveDevice host;
static VkBuffer staging;
static VkDeviceMemory memory;
static void* mapped;
static uint32_t frame, bytes, header[4];
static float camera[35];

static uint32_t extensions(const LiveDevice* h, LiveExtensions* out) {
    (void)h;
    out->count = 0;
    return 0;
}

static uint32_t attach(const LiveDevice* h) {
    if (!getenv("TENON_TEST_GUIDES"))
        return 1;
    host = *h;
    fputs("TEST ONLY | Vulkan guide recorder and nearest blit | no DLSS inference\n", stderr);
    return 0;
}

static uint32_t limits(const LiveSettings* s, DlssRange* out) {
    uint32_t w = s->output_width, h = s->output_height;
    unsigned divisor = s->preset == 5 ? 1 : 2;
    *out = (DlssRange){w / divisor, h / divisor, w / 3, h / 3, w, h};
    return 0;
}

static uint32_t create(const LiveSettings* cfg, VkCommandBuffer cmd) {
    (void)cmd;
    /** Allow ultrawide test windows without raising the staging buffer budget. */
    const int panel = getenv("TENON_TEST_PANEL") != NULL;
    const uint32_t side = panel ? 1280 : 512;
    if (cfg->output_width > (panel ? 1920u : side) || cfg->output_height > side ||
        cfg->output_width * cfg->output_height > side * side)
        return 1;
    /** Simulate a rejected Ultra Performance profile after Vulkan device creation. */
    if (panel && cfg->preset == 4)
        return 1;
    VkBufferCreateInfo buffer = {.sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO,
                                 .usage = VK_BUFFER_USAGE_TRANSFER_DST_BIT,
                                 .size = cfg->output_width * cfg->output_height * 64u + 64u};
    if (vkCreateBuffer(host.device, &buffer, NULL, &staging) != VK_SUCCESS)
        return 1;
    VkPhysicalDeviceMemoryProperties properties;
    VkMemoryRequirements req;
    vkGetPhysicalDeviceMemoryProperties(host.gpu, &properties);
    vkGetBufferMemoryRequirements(host.device, staging, &req);
    const unsigned flags =
        VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;
    for (unsigned i = 0; i < properties.memoryTypeCount; ++i) {
        if (!(req.memoryTypeBits & (1u << i)) ||
            (properties.memoryTypes[i].propertyFlags & flags) != flags)
            continue;
        VkMemoryAllocateInfo alloc = {.sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
                                      .memoryTypeIndex = i,
                                      .allocationSize = req.size};
        return vkAllocateMemory(host.device, &alloc, NULL, &memory) != VK_SUCCESS ||
               vkBindBufferMemory(host.device, staging, memory, 0) != VK_SUCCESS ||
               vkMapMemory(host.device, memory, 0, req.size, 0, &mapped) != VK_SUCCESS;
    }
    return 1;
}

static void flush(void) {
    if (!bytes)
        return;
    char name[64];
    snprintf(name, sizeof(name), "guide-%03u.bin", frame++);
    if (getenv("TENON_TEST_PANEL")) {
        bytes = 0;
        return;
    }
    FILE* file = fopen(name, "wb");
    if (!file || !fwrite(header, sizeof(header), 1, file) ||
        !fwrite(camera, sizeof(camera), 1, file) || !fwrite(mapped, bytes, 1, file) || fclose(file))
        abort();
    bytes = 0;
}

static void save_presentation(void);
static void release(void) {
    save_presentation();
    flush();
    if (mapped)
        vkUnmapMemory(host.device, memory);
    if (staging)
        vkDestroyBuffer(host.device, staging, NULL);
    if (memory)
        vkFreeMemory(host.device, memory, NULL);
    mapped = NULL;
    staging = VK_NULL_HANDLE;
    memory = VK_NULL_HANDLE;
}

static void transition(VkCommandBuffer cmd, VkImage image, bool output, bool after) {
    VkImageLayout base =
        output ? VK_IMAGE_LAYOUT_GENERAL : VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
    VkImageLayout transfer =
        output ? VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL : VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL;
    VkImageMemoryBarrier barrier = {
        .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
        .oldLayout = after ? transfer : base,
        .newLayout = after ? base : transfer,
        .srcAccessMask = VK_ACCESS_MEMORY_WRITE_BIT | VK_ACCESS_MEMORY_READ_BIT,
        .dstAccessMask = VK_ACCESS_MEMORY_WRITE_BIT | VK_ACCESS_MEMORY_READ_BIT,
        .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
        .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
        .image = image,
        .subresourceRange = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1}};
    vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                         VK_PIPELINE_STAGE_ALL_COMMANDS_BIT, 0, 0, NULL, 0, NULL, 1, &barrier);
}

#include "record_frame.h"

static uint32_t record(LiveFrame* f) {
    save_presentation();
    flush();
    header[0] = f->width;
    header[1] = f->height;
    header[2] = f->reset;
    header[3] = host.flags;
    camera[0] = f->jitter_x;
    camera[1] = f->jitter_y;
    camera[2] = f->milliseconds;
    memcpy(camera + 3, f->view, sizeof(f->view));
    memcpy(camera + 19, f->clip, sizeof(f->clip));
    const VkImageSubresourceLayers layer = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1};
    for (unsigned i = 0; i <= GUIDE_COUNT; ++i) {
        if (i == OUTPUT_HDR || (i >= IMAGE_COUNT && i < GUIDE_COUNT && !(host.flags & LIVE_NGX_RR)))
            continue;
        LiveImage input = i == GUIDE_COUNT ? f->bias : f->images[i];
        unsigned stride = i == INPUT_DEPTH || i == INPUT_DISTANCE || i == GUIDE_COUNT ? 4 : 8;
        if (!input.image || !input.view || input.width < f->width || input.height < f->height)
            return 1;
        transition(f->cmd, input.image, false, false);
        bytes = (bytes + 7u) & ~7u;
        VkBufferImageCopy copy = {.bufferOffset = bytes,
                                  .imageSubresource = layer,
                                  .imageExtent = {f->width, f->height, 1}};
        vkCmdCopyImageToBuffer(f->cmd, input.image, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, staging,
                               1, &copy);
        bytes += f->width * f->height * stride;
        if (i == INPUT_HDR) {
            LiveImage output = f->images[OUTPUT_HDR];
            VkImageBlit area = {.srcSubresource = layer,
                                .dstSubresource = layer,
                                .srcOffsets = {{0}, {(int)f->width, (int)f->height, 1}},
                                .dstOffsets = {{0}, {(int)output.width, (int)output.height, 1}}};
            transition(f->cmd, output.image, true, false);
            vkCmdBlitImage(f->cmd, input.image, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, output.image,
                           VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1, &area, VK_FILTER_NEAREST);
            transition(f->cmd, output.image, true, true);
        }
        transition(f->cmd, input.image, false, true);
    }
    VkMemoryBarrier ready = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                             .srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT,
                             .dstAccessMask = VK_ACCESS_HOST_READ_BIT};
    vkCmdPipelineBarrier(f->cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, 1,
                         &ready, 0, NULL, 0, NULL);
    return 0;
}

const LiveApi* tenon_ngx_live(uint32_t version, size_t size) {
    static const LiveApi api = {extensions, attach,  limits,           create,  record,
                                release,    release, generation_limit, generate};
    return version == LIVE_NGX_ABI && size == sizeof(api) ? &api : NULL;
}
