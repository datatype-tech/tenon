#ifndef TENON_TEST_RECORD_FRAME_H
#define TENON_TEST_RECORD_FRAME_H

/** Release builds never link this module. Replace generated output with an
 * opaque marker and archive the three real inputs once per presentation group. */
static unsigned pending_group, reading_bytes, presentation[4], expected_index;

static void save_presentation(void) {
    if (!reading_bytes)
        return;
    char name[64];
    snprintf(name, sizeof(name), "presentation-%03u.bin", pending_group++);
    if (getenv("TENON_TEST_PANEL")) {
        reading_bytes = 0;
        return;
    }
    FILE* out = fopen(name, "wb");
    if (!out || !fwrite(presentation, sizeof(presentation), 1, out) ||
        !fwrite(mapped, reading_bytes, 1, out) || fclose(out))
        abort();
    reading_bytes = 0;
}

static unsigned generation_limit(void) {
    if (!(host.flags & LIVE_NGX_FG))
        return 0;
    return getenv("TENON_TEST_FG_CAP3") ? 3 : 6;
}

static uint32_t generate(const LiveFrame* f, const LiveInterpolation* fg) {
    /** A fresh device receives the ongoing session's absolute frame numbers. */
    static uint64_t offset;
    uint64_t recorded = frame + (bytes != 0);
    if (fg && fg->reset && fg->index == 1 && getenv("TENON_TEST_PANEL")) {
        if (fg->serial < recorded)
            return 1;
        offset = fg->serial - recorded;
    }
    if (!generation_limit() || !f || !fg || !fg->count || fg->count >= generation_limit() ||
        fg->index != expected_index + 1 || !fg->serial || fg->serial != recorded + offset)
        return 1;
    if (getenv("TENON_TEST_FAIL_FRAME") && fg->serial == 2 && fg->index == 2)
        return 2;
    flush();
    VkCommandBuffer cmd = f->cmd;
    if (fg->index == 1) {
        const LiveImage* images[] = {&fg->backbuffer, &fg->hudless, &fg->alpha};
        unsigned w = fg->backbuffer.width, h = fg->backbuffer.height;
        presentation[0] = w;
        presentation[1] = h;
        presentation[2] = fg->count;
        presentation[3] = fg->reset;
        for (unsigned i = 0; i < 3; ++i) {
            if (i == 2 && !fg->alpha.image)
                continue;
            if (images[i]->width != w || images[i]->height != h)
                return 1;
            VkBufferImageCopy copy = {.bufferOffset = reading_bytes,
                                      .imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 0, 1},
                                      .imageExtent = {w, h, 1}};
            VkImage image = images[i]->image;
            transition(cmd, image, false, false);
            vkCmdCopyImageToBuffer(cmd, image, VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, staging, 1,
                                   &copy);
            transition(cmd, image, false, true);
            reading_bytes += w * h * (i == 2 ? 1 : 4);
        }
        VkMemoryBarrier barrier = {.sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
                                   .srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT,
                                   .dstAccessMask = VK_ACCESS_HOST_READ_BIT};
        vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, 1,
                             &barrier, 0, NULL, 0, NULL);
    }
    VkClearColorValue marker = {.float32 = {1.f, 0.f, 1.f, 1.f}};
    VkImageSubresourceRange range = {VK_IMAGE_ASPECT_COLOR_BIT, 0, 1, 0, 1};
    vkCmdClearColorImage(cmd, fg->output.image, VK_IMAGE_LAYOUT_GENERAL, &marker, 1, &range);
    expected_index = fg->index == fg->count ? 0 : fg->index;
    return 0;
}
#endif
