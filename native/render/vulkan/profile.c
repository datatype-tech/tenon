#include "geometry.h"
#include <inttypes.h>
#include <string.h>

/** One command buffer is in flight at a time. Reuse the query slots after its existing fence. */
static void enable(Gpu* g) {
    GpuProfile* t = &g->profile;
    unsigned bits = g->d.timestamp_bits;
    t->requested = true;
    gpu_counter_enable(g);
    if (!bits || bits > 64 || !(g->d.properties.limits.timestampPeriod > 0))
        return;
    t->mask = UINT64_MAX >> (64 - bits);
    VkQueryPoolCreateInfo info = {.sType = VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
                                  .queryType = VK_QUERY_TYPE_TIMESTAMP,
                                  .queryCount = TIME_SLOTS};
    if (vkCreateQueryPool(g->d.device, &info, NULL, &t->pool) != VK_SUCCESS)
        t->pool = VK_NULL_HANDLE;
}

void gpu_time_free(Gpu* g) {
    if (!g || !g->profile.requested)
        return;
    vkDestroyQueryPool(g->d.device, g->profile.invocations.pool, NULL);
    vkDestroyQueryPool(g->d.device, g->profile.pool, NULL);
    g->profile = (GpuProfile){0};
}

void gpu_time_begin(Gpu* g) {
    GpuProfile* t = &g->profile;
    if (!t->pool)
        return;
    t->marks = 1;
    vkCmdResetQueryPool(g->cmd, t->pool, 0, TIME_SLOTS);
    vkCmdWriteTimestamp(g->cmd, VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT, t->pool, 0);
}

void gpu_time_mark(Gpu* g, GpuInterval interval) {
    GpuProfile* t = &g->profile;
    if (!t->pool)
        return;
    if (!t->marks || t->marks >= TIME_SLOTS) {
        t->lost = true;
        return;
    }
    t->stage[t->marks] = interval;
    vkCmdWriteTimestamp(g->cmd, VK_PIPELINE_STAGE_BOTTOM_OF_PIPE_BIT, t->pool, t->marks++);
}

void gpu_time_collect(Gpu* g) {
    GpuProfile* t = &g->profile;
    unsigned marks = t->marks;
    t->marks = 0;
    if (marks < 2)
        return;
    uint64_t ticks[TIME_SLOTS];
    if (vkGetQueryPoolResults(g->d.device, t->pool, 0, marks, sizeof ticks, ticks, sizeof *ticks,
                              VK_QUERY_RESULT_64_BIT) != VK_SUCCESS) {
        t->lost = true;
        return;
    }
    for (unsigned i = 1; i < marks; ++i) {
        GpuInterval k = t->stage[i];
        uint64_t delta = (ticks[i] - ticks[i - 1]) & t->mask;
        t->ns[k] += (double)delta * g->d.properties.limits.timestampPeriod;
        ++t->count[k];
    }
}

static void write_times(GpuProfile* t, FILE* out, bool delayed) {
    static const char* const keys[TIME_STAGES] = {
        "build", "texture", "trace",    "filter",     "guides", "input", "sr",
        "rr",    "tone",    "download", "generation", "blit",   "hud"};
    bool started = false;
    for (unsigned i = 0; !t->lost && i < TIME_STAGES; ++i) {
        if (!t->count[i])
            continue;
        if (!started) {
            if (delayed)
                fprintf(out, ",\"displayGpu\":{\"frame\":%d", t->frame);
            fputs(",\"gpuUs\":{", out);
        }
        fprintf(out, "%s\"%s\":%" PRIu64, started ? "," : "", keys[i],
                (uint64_t)(t->ns[i] * 0.001 + 0.5));
        started = true;
    }
    if (started) {
        if (t->count[TIME_TRACE])
            fprintf(out, ",\"tiles\":%u,\"batches\":%u,\"filmReadBytes\":%" PRIu64,
                    t->count[TIME_TRACE], t->batches, t->film_bytes);
        if (t->count[TIME_INPUT])
            fprintf(out, ",\"inputUploadBytes\":%" PRIu64, t->upload_bytes);
        if (t->count[TIME_TONE] || t->output_bytes)
            fprintf(out, ",\"outputReadBytes\":%" PRIu64, t->output_bytes);
        if (t->count[TIME_HUD])
            fprintf(out, ",\"hudUploadBytes\":%" PRIu64, t->hud_bytes);
        if (t->count[TIME_GENERATE])
            fprintf(out, ",\"evaluations\":%u", t->count[TIME_GENERATE]);
        if (t->count[TIME_BLIT])
            fprintf(out, ",\"blits\":%u", t->count[TIME_BLIT]);
        fputs(delayed ? "}}" : "}", out);
    }
    memset(t->ns, 0, sizeof t->ns);
    memset(t->count, 0, sizeof t->count);
    t->batches = 0;
    t->film_bytes = t->upload_bytes = t->output_bytes = t->hud_bytes = 0;
    t->lost = false;
}

/** Pose starts a trace frame. Generation and WSI execute after resolve, so publish their
 * elapsed times with the original index at the next pose or when closing the file. */
void gpu_time_event(Gpu* g, int stage, int frame, FILE* out) {
    if (!g)
        return;
    GpuProfile* t = &g->profile;
    if (!t->requested && stage == 1)
        enable(g);
    if (stage == 3) {
        pipeline_trace(&g->cache, out);
        geometry_trace(g, out);
    }
    if (t->invocations.pool && (stage == 0 || stage == 1 || stage == 3))
        gpu_counter_event(g, out, stage == 3);
    if (!t->pool)
        return;
    if (stage == 1 || stage == 0) {
        write_times(t, out, true);
        t->frame = frame;
    } else if (stage == 3 || stage == 8) {
        write_times(t, out, false);
    }
}
