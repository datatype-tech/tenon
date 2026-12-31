#include "photo.h"
#ifdef TENON_COMPUTE
#include "context.h"
#include <math.h>
#include <string.h>

static Storage linear, output;
static unsigned sample, row, rows;
enum { PHOTO_HEADER = 10 };

void vk_photo_end(void) {
    /** Restore the live descriptors, including the existing accumulation and
     * temporal history. No submission can still be using the photo buffers. */
    storage_bind(6, &vk.io[6]);
    storage_bind(7, &vk.io[7]);
    storage_release(&linear);
    storage_release(&output);
}

uint32_t* vk_photo_begin(int samples, PhotoSettings lens) {
    uint32_t n = (uint32_t)lens.width * lens.height;
    uint32_t size = n * 16;
    uint32_t bytes = size + PHOTO_HEADER * 4;
    if (!vk.device || !vk.io[7].object || vk.image_width != screen.width ||
        vk.image_height != screen.height || bytes > vk.max_range || !compute_lenses())
        return NULL;
    VkBufferUsageFlags flags = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT;
    if (!storage_create(&linear, size, flags, true) ||
        !storage_create(&output, bytes, flags, false)) {
        vk_photo_end();
        return NULL;
    }
    storage_bind(6, &linear);
    storage_bind(7, &output);
    uint32_t* args = output.mapped;
    args[1] = samples;
    float camera[] = {exp2f(lens.ev), lens.focus, lens.aperture};
    memcpy(args + 4, camera, sizeof camera);
    args[7] = lens.bounces;
    args[8] = lens.width;
    args[9] = lens.height;
    row = sample = 0;
    rows = 8;
    return args + PHOTO_HEADER;
}

static void dispatch(unsigned pipeline, unsigned width, unsigned count) {
    vk.CmdBindPipeline(vk.cmd, VK_PIPELINE_BIND_POINT_COMPUTE, vk.pipeline[pipeline]);
    vk.CmdDispatch(vk.cmd, (width + 7) / 8, (count + 7) / 8, 1);
}

int vk_photo_work(void) {
    uint32_t* args = output.mapped;
    const unsigned width = args[8], height = args[9];
    const unsigned samples = args[1], planes = samples + DEVELOP - CONDITION + 1;
    const unsigned stage = sample < samples ? EXPOSE : CONDITION + sample - samples;
    const unsigned count = height - row < rows ? height - row : rows;
    args[0] = sample < samples ? sample : samples - 1;
    args[2] = row;
    args[3] = count;
    double t = port_seconds();
    if (!compute_record())
        return -1;
    const VkPipelineStageFlags cs = VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT;
    const VkAccessFlags write = VK_ACCESS_SHADER_WRITE_BIT, read = VK_ACCESS_SHADER_READ_BIT;
    compute_sync(VK_PIPELINE_STAGE_TRANSFER_BIT | cs, VK_ACCESS_TRANSFER_WRITE_BIT | write, cs,
                 read | write);
    vk.CmdBindDescriptorSets(vk.cmd, VK_PIPELINE_BIND_POINT_COMPUTE, vk.layout[0], 0, 1, &vk.set[0],
                             0, NULL);
    dispatch(stage, width, count);
    row += count;
    if (row == height) {
        row = 0;
        sample++;
    }
    if (!compute_submit())
        return -1;
    /** Bound each slice so the event pump can process F8 between submissions. */
    double elapsed = port_seconds() - t;
    if (elapsed > .045 && rows > 8)
        rows /= 2;
    else if (elapsed < .012 && rows * width < 131072 && rows < height)
        rows *= 2;
    return (int)((sample * height + row) * 1000 / (planes * height));
}
#else
uint32_t* vk_photo_begin(int samples, PhotoSettings lens) {
    (void)samples;
    (void)lens;
    return 0;
}
int vk_photo_work(void) {
    return -1;
}
void vk_photo_end(void) {
}
#endif
