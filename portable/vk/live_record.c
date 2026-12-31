#ifdef TENON_COMPUTE
#include "live.h"

static void dispatch(VkPipeline program, unsigned width, unsigned height) {
    VkDescriptorSet sets[] = {vk.set[0], live.set};
    vk.CmdBindDescriptorSets(vk.cmd, VK_PIPELINE_BIND_POINT_COMPUTE, live.layout, 0, 2, sets, 0,
                             NULL);
    vk.CmdBindPipeline(vk.cmd, VK_PIPELINE_BIND_POINT_COMPUTE, program);
    vk.CmdDispatch(vk.cmd, (width + 7) / 8, (height + 7) / 8, 1);
}

/** Rebind all state after NGX. Commands recorded by the vendor are free to
 * change descriptors and pipelines. Display grading uses a later dispatch. */
bool live_record(const PortPacket* packet) {
    LiveFrame* f = &live.frame;
    if (!packet->data[176][3])
        f->reset = 1;
    live_transition(true, false);
    compute_clock_stamp(0, false);
    dispatch(live.trace, f->width, f->height);
    compute_clock_stamp(0, true);
    live_transition(false, false);
    compute_clock_stamp(1, false);
    if (!live_check(live.api->evaluate(f), "evaluate"))
        return false;
    live_transition(false, true);
    dispatch(live.resolve, packet->width, packet->height);
    compute_clock_stamp(1, true);
    return true;
}
#endif
