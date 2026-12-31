#include "gpu.h"
#include <inttypes.h>

/** Allocate an independent pipeline-statistics pool only for an active trace. */
void gpu_counter_enable(Gpu* g) {
    if (!g->d.statistics)
        return;
    VkQueryPoolCreateInfo info = {
        .sType = VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
        .queryType = VK_QUERY_TYPE_PIPELINE_STATISTICS,
        .queryCount = TILE_BATCH * 2,
        .pipelineStatistics = VK_QUERY_PIPELINE_STATISTIC_COMPUTE_SHADER_INVOCATIONS_BIT};
    if (vkCreateQueryPool(g->d.device, &info, NULL, &g->profile.invocations.pool) != VK_SUCCESS)
        g->profile.invocations.pool = VK_NULL_HANDLE;
}

/** Bracket a known engine dispatch. A KHR trace and any provider work use other pipelines. */
void gpu_dispatch(Gpu* g, uint32_t width, uint32_t height, bool filter) {
    Invocations* q = &g->profile.invocations;
    uint32_t x = (width + 7) / 8, y = (height + 7) / 8;
    if (q->pending >= TILE_BATCH * 2)
        q->lost = true;
    if (!q->pool || q->lost) {
        vkCmdDispatch(g->cmd, x, y, 1);
        return;
    }
    if (!q->pending)
        vkCmdResetQueryPool(g->cmd, q->pool, 0, TILE_BATCH * 2);
    unsigned slot = q->pending++;
    q->filter[slot] = filter;
    vkCmdBeginQuery(g->cmd, q->pool, slot, 0);
    vkCmdDispatch(g->cmd, x, y, 1);
    vkCmdEndQuery(g->cmd, q->pool, slot);
}

/** The submission has already completed. Do not add a wait just to collect statistics. */
void gpu_counter_collect(Gpu* g) {
    Invocations* q = &g->profile.invocations;
    uint64_t counts[TILE_BATCH * 2];
    unsigned n = q->pending;
    q->pending = 0;
    if (!n || q->lost)
        return;
    if (vkGetQueryPoolResults(g->d.device, q->pool, 0, n, sizeof counts, counts, sizeof *counts,
                              VK_QUERY_RESULT_64_BIT) != VK_SUCCESS) {
        q->lost = true;
        return;
    }
    for (unsigned i = 0; i < n; ++i) {
        unsigned target = q->filter[i] ? 1 : 0;
        q->values[target] += counts[i];
        q->observed[target] = true;
    }
}

/** Omit unavailable or incomplete samples, including any pass that did not dispatch. */
void gpu_counter_event(Gpu* g, FILE* out, bool publish) {
    Invocations* q = &g->profile.invocations;
    if (publish && !q->lost && !q->pending && (q->observed[0] || q->observed[1])) {
        fputs(",\"gpuInvocations\":{", out);
        if (q->observed[0])
            fprintf(out, "\"compute\":%" PRIu64, q->values[0]);
        if (q->observed[1])
            fprintf(out, "%s\"filter\":%" PRIu64, q->observed[0] ? "," : "", q->values[1]);
        fputc('}', out);
    }
    *q = (Invocations){.pool = q->pool};
}
