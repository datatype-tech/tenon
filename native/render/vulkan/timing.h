#ifndef TENON_VULKAN_TIMING_H
#define TENON_VULKAN_TIMING_H
#include <stdio.h>
#include <vulkan/vulkan_core.h>

/** Attach a real application frame to a submission. Zero releases stale queue attribution. */
static inline void timing_submit(unsigned revision, uint64_t frame, VkSubmitInfo* submit,
                                 VkLatencySubmissionPresentIdNV* id) {
    if (revision < 3)
        return;
    *id = (VkLatencySubmissionPresentIdNV){.sType =
                                               VK_STRUCTURE_TYPE_LATENCY_SUBMISSION_PRESENT_ID_NV,
                                           .pNext = submit->pNext,
                                           .presentID = frame};
    submit->pNext = id;
}

/** Write a JSON array only when the driver has new, complete reports.
 * @param last Last published present ID for this sink. The driver reports frames asynchronously.
 * @return Number of written reports. Durations are in microseconds, with no scanout estimate.
 */
unsigned timing_reports(PFN_vkGetLatencyTimingsNV query, VkDevice device, VkSwapchainKHR swapchain,
                        uint64_t frame, uint64_t* last, FILE* out, const char* prefix);
#endif
