#ifdef TENON_COMPUTE
#include "context.h"
#include "monitor.h"

/** Device timing is optional, including on a compute-only queue. Missing
 * support or a query allocation failure must not disable the renderer. */
static bool prepare(void) {
    if (vk.timer)
        return true;
    if (vk.valid_bits < 1 || vk.valid_bits > 64 || !(vk.ns_per_tick > 0))
        return false;
#define LOAD(name)                                                                                 \
    if (!(vk.name = (PFN_vk##name)vk.GetDeviceProcAddr(vk.device, "vk" #name)))                    \
        return false;
    TIMING_OPS(LOAD)
#undef LOAD
    VkQueryPoolCreateInfo info = {.sType = VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
                                  .queryType = VK_QUERY_TYPE_TIMESTAMP,
                                  .queryCount = 6};
    VkQueryPool pool;
    if (vk.CreateQueryPool(vk.device, &info, NULL, &pool) != VK_SUCCESS)
        return false;
    vk.timer = pool;
    return true;
}

void compute_clock_begin(void) {
    vk.measured = 0;
    vk.timing = port_debug || port_profile || port_trace_path;
    if (!vk.timing)
        return;
    if (!prepare()) {
        vk.timing = false;
        vk.valid_bits = 0;
        return;
    }
    vk.CmdResetQueryPool(vk.cmd, vk.timer, 0, 6);
}

void compute_clock_stamp(unsigned stage, bool end) {
    if (!vk.timing)
        return;
    /** Pair timestamps only for dispatched kernels. A cached frame may
     * run only the post passes, with no primary or fill pass. */
    unsigned id = vk.measured * 2 + end;
    vk.CmdWriteTimestamp(
        vk.cmd, end ? VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT : VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT,
        vk.timer, id);
    if (end)
        vk.labels[vk.measured++] = stage;
}

/** The normal presentation fence already completed. Do not add a host
 * wait, or read slots for dispatches omitted on this frame. */
void compute_clock_read(void) {
    if (!vk.measured)
        return;
    uint64_t t[6];
    if (vk.GetQueryPoolResults(vk.device, vk.timer, 0, 2 * vk.measured, sizeof t, t, sizeof(*t),
                               VK_QUERY_RESULT_64_BIT) != VK_SUCCESS)
        return;
    uint64_t valid = UINT64_MAX >> (64 - vk.valid_bits);
    for (unsigned i = 0; i < vk.measured; ++i) {
        uint64_t ticks = (t[2 * i + 1] - t[2 * i]) & valid;
        unsigned stage = vk.labels[i];
        metrics.gpu[stage] = ticks * vk.ns_per_tick * 1e-6;
        metrics.gpu_mask |= 1u << stage;
    }
}
#endif
