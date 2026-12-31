#include "render/vulkan/timing.h"
#undef NDEBUG
#include <assert.h>
#include <string.h>

static unsigned requested, available, writes;
static VkLatencyTimingsFrameReportNV values[8];

/** Model a driver with a rolling window and asynchronously completed samples. */
static VKAPI_ATTR void VKAPI_CALL query(VkDevice device, VkSwapchainKHR swapchain,
                                        VkGetLatencyMarkerInfoNV* info) {
    assert(!device && swapchain);
    assert(info->sType == VK_STRUCTURE_TYPE_GET_LATENCY_MARKER_INFO_NV && !info->pNext);
    ++requested;
    if (!info->pTimings) {
        assert(info->timingCount == 0);
        info->timingCount = available;
        return;
    }
    assert(info->timingCount <= 128 && writes <= info->timingCount);
    for (unsigned i = 0; i < writes; ++i) {
        assert(info->pTimings[i].sType == VK_STRUCTURE_TYPE_LATENCY_TIMINGS_FRAME_REPORT_NV);
        assert(!info->pTimings[i].pNext);
        info->pTimings[i] = values[i];
    }
    info->timingCount = writes;
}

static void attribution(void) {
    VkLatencySubmissionPresentIdNV id = {0};
    VkTimelineSemaphoreSubmitInfo next = {.sType = VK_STRUCTURE_TYPE_TIMELINE_SEMAPHORE_SUBMIT_INFO};
    VkSubmitInfo submit = {.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .pNext = &next};
    timing_submit(2, 101, &submit, &id);
    assert(submit.pNext == &next && !id.presentID);
    timing_submit(3, UINT64_C(1) << 46, &submit, &id);
    assert(submit.pNext == &id && id.pNext == &next && id.presentID == (UINT64_C(1) << 46));
    assert(id.sType == VK_STRUCTURE_TYPE_LATENCY_SUBMISSION_PRESENT_ID_NV);
    submit.pNext = NULL;
    timing_submit(4, 0, &submit, &id);
    assert(submit.pNext == &id && !id.presentID && !id.pNext);
}

int main(void) {
    attribution();
    VkSwapchainKHR swapchain = (VkSwapchainKHR)(uintptr_t)1;
    FILE* out = tmpfile();
    assert(out);
    uint64_t last = 0;
    assert(!timing_reports(NULL, NULL, swapchain, 1, &last, out, "x"));
    assert(!timing_reports(query, NULL, VK_NULL_HANDLE, 1, &last, out, "x"));
    assert(!requested);
    assert(!timing_reports(query, NULL, swapchain, 1, &last, out, "x"));
    assert(requested == 1 && ftell(out) == 0);
    available = 500;
    writes = 6;
    VkLatencyTimingsFrameReportNV row = {.simStartTimeUs = 10,
                                        .inputSampleTimeUs = 11,
                                        .simEndTimeUs = 14,
                                        .renderSubmitStartTimeUs = 14,
                                        .renderSubmitEndTimeUs = 24,
                                        .gpuRenderStartTimeUs = 20,
                                        .gpuRenderEndTimeUs = 28,
                                        .driverStartTimeUs = 29,
                                        .driverEndTimeUs = 14};
    for (unsigned i = 0; i < writes; ++i) {
        values[i] = row;
        values[i].presentID = i;
    }
    values[2].presentID = 1;
    values[3].gpuRenderEndTimeUs = 0;
    values[4].simEndTimeUs = 9;
    assert(timing_reports(query, NULL, swapchain, 4, &last, out, "A") == 1);
    assert(last == 1);
    assert(!timing_reports(query, NULL, swapchain, 4, &last, out, "x"));
    values[3].gpuRenderEndTimeUs = 28;
    values[3].presentStartTimeUs = 24;
    values[3].presentEndTimeUs = 24;
    values[4].simEndTimeUs = 14;
    assert(timing_reports(query, NULL, swapchain, 4, &last, out, "B") == 2);
    assert(last == 4);
    assert(!timing_reports(query, NULL, swapchain, 4, &last, out, "x"));
    assert(requested == 7);
    char data[512] = {0};
    rewind(out);
    size_t n = fread(data, 1, sizeof(data) - 1, out);
    assert(n > 0 && !strcmp(data,
        "A[{\"id\":1,\"simUs\":4,\"submitUs\":10,\"gpuUs\":8,\"inputToGpuUs\":17}]"
        "B[{\"id\":3,\"simUs\":4,\"submitUs\":10,\"gpuUs\":8,\"inputToGpuUs\":17,\"presentUs\":0},"
        "{\"id\":4,\"simUs\":4,\"submitUs\":10,\"gpuUs\":8,\"inputToGpuUs\":17}]"));
    fclose(out);
    return 0;
}
