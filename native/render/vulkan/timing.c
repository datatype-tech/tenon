#include "timing.h"
#include <inttypes.h>
#include <stdbool.h>

static bool interval(uint64_t begin, uint64_t end) {
    return begin && begin <= end;
}

static bool complete(const VkLatencyTimingsFrameReportNV* r) {
    return interval(r->simStartTimeUs, r->inputSampleTimeUs) &&
           interval(r->inputSampleTimeUs, r->simEndTimeUs) &&
           interval(r->simEndTimeUs, r->renderSubmitStartTimeUs) &&
           interval(r->renderSubmitStartTimeUs, r->renderSubmitEndTimeUs) &&
           interval(r->renderSubmitStartTimeUs, r->gpuRenderStartTimeUs) &&
           interval(r->gpuRenderStartTimeUs, r->gpuRenderEndTimeUs);
}

static void duration(FILE* out, const char* key, uint64_t begin, uint64_t end) {
    if (interval(begin, end))
        fprintf(out, ",\"%s\":%" PRIu64, key, end - begin);
}

static void report(FILE* out, const VkLatencyTimingsFrameReportNV* r) {
    fprintf(out, "{\"id\":%" PRIu64, r->presentID);
    duration(out, "simUs", r->simStartTimeUs, r->simEndTimeUs);
    duration(out, "submitUs", r->renderSubmitStartTimeUs, r->renderSubmitEndTimeUs);
    duration(out, "gpuUs", r->gpuRenderStartTimeUs, r->gpuRenderEndTimeUs);
    duration(out, "inputToGpuUs", r->inputSampleTimeUs, r->gpuRenderEndTimeUs);
    duration(out, "driverUs", r->driverStartTimeUs, r->driverEndTimeUs);
    duration(out, "queueUs", r->osRenderQueueStartTimeUs, r->osRenderQueueEndTimeUs);
    duration(out, "presentUs", r->presentStartTimeUs, r->presentEndTimeUs);
    fputc('}', out);
}

unsigned timing_reports(PFN_vkGetLatencyTimingsNV query, VkDevice device, VkSwapchainKHR swapchain,
                        uint64_t frame, uint64_t* last, FILE* out, const char* prefix) {
    if (!query || !swapchain || *last >= frame)
        return 0;
    VkGetLatencyMarkerInfoNV info = {.sType = VK_STRUCTURE_TYPE_GET_LATENCY_MARKER_INFO_NV};
    query(device, swapchain, &info);
    if (!info.timingCount)
        return 0;
    enum { CAPACITY = 128 };
    VkLatencyTimingsFrameReportNV samples[CAPACITY];
    uint32_t capacity = info.timingCount > CAPACITY ? CAPACITY : info.timingCount;
    for (uint32_t i = 0; i < capacity; ++i)
        samples[i] = (VkLatencyTimingsFrameReportNV){
            .sType = VK_STRUCTURE_TYPE_LATENCY_TIMINGS_FRAME_REPORT_NV};
    info.timingCount = capacity;
    info.pTimings = samples;
    query(device, swapchain, &info);
    unsigned count = 0;
    for (uint32_t i = 0; i < info.timingCount && i < capacity; ++i) {
        const VkLatencyTimingsFrameReportNV* r = &samples[i];
        if (r->presentID <= *last || r->presentID > frame || !complete(r))
            continue;
        if (!count)
            fputs(prefix, out);
        fputc(count ? ',' : '[', out);
        report(out, r);
        *last = r->presentID;
        ++count;
    }
    if (count)
        fputc(']', out);
    return count;
}
