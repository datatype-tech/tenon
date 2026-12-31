#ifdef TENON_COMPUTE
#include "display.h"
#include <inttypes.h>

bool display_latency(void) {
    if (!display.revision)
        return true;
    VkLatencySleepModeInfoNV mode = {.sType = VK_STRUCTURE_TYPE_LATENCY_SLEEP_MODE_INFO_NV,
                                     .lowLatencyMode = VK_TRUE,
                                     .lowLatencyBoost = display.boost};
    return display.SetLatencySleepModeNV(vk.device, display.chain.handle, &mode) == VK_SUCCESS;
}

static void marker(VkLatencyMarkerNV kind) {
    VkSetLatencyMarkerInfoNV mark = {.sType = VK_STRUCTURE_TYPE_SET_LATENCY_MARKER_INFO_NV,
                                     .presentID = display.frame,
                                     .marker = kind};
    display.SetLatencyMarkerNV(vk.device, display.chain.handle, &mark);
}

void display_reset_markers(void) {
    display.simulation = display.rendering = false;
}

/** Wait once before the first input sample for a real frame. The timeline
 * value survives swapchain changes and must never decrease. */
bool display_input(void) {
    DisplayChain* s = &display.chain;
    Box2 size = port_client_area();
    if ((s->stale || !s->handle || size.w != (int)s->extent.width ||
         size.h != (int)s->extent.height) &&
        !display_resize())
        return false;
    if (!display.clock || !s->handle || s->stale || display.simulation || display.rendering)
        return true;
    VkLatencySleepInfoNV signal = {.sType = VK_STRUCTURE_TYPE_LATENCY_SLEEP_INFO_NV,
                                   .signalSemaphore = display.clock,
                                   .value = ++display.frame};
    VkSemaphoreWaitInfo wait = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
                                .semaphoreCount = 1,
                                .pSemaphores = &display.clock,
                                .pValues = &display.frame};
    if (display.LatencySleepNV(vk.device, s->handle, &signal) != VK_SUCCESS ||
        display.wait(vk.device, &wait, 2000000000u) != VK_SUCCESS) {
        fputs("Tenon: Reflex input synchronization failed\n", stderr);
        return false;
    }
    display.simulation = true;
    marker(VK_LATENCY_MARKER_SIMULATION_START_NV);
    marker(VK_LATENCY_MARKER_INPUT_SAMPLE_NV);
    return true;
}

void display_render(void) {
    if (!display.simulation)
        return;
    marker(VK_LATENCY_MARKER_SIMULATION_END_NV);
    marker(VK_LATENCY_MARKER_RENDERSUBMIT_START_NV);
    display.simulation = false;
    display.rendering = true;
}

void display_marker(bool begin) {
    if (!display.rendering)
        return;
    if (begin) {
        marker(VK_LATENCY_MARKER_RENDERSUBMIT_END_NV);
        marker(VK_LATENCY_MARKER_PRESENT_START_NV);
    } else {
        marker(VK_LATENCY_MARKER_PRESENT_END_NV);
        display.rendering = false;
        if (getenv("TENON_NGX_TRACE"))
            fprintf(stderr, "Tenon Reflex: presented frame=%" PRIu64 "\n", display.frame);
    }
}

void display_report(FILE* out) {
    if (!display.surface)
        return;
    fprintf(out, ",\"presentation\":\"vulkan\",\"reflex\":\"%s\"",
            !display.revision ? "off"
            : display.boost   ? "boost"
                              : "on");
    if (display.rendering)
        fprintf(out, ",\"nvPresent\":%" PRIu64, display.frame);
    pacing_report(&display.pacing, vk.device, display.chain.handle, out);
    timing_reports(display.GetLatencyTimingsNV, vk.device, display.chain.handle, display.frame,
                   &display.reported, out, ",\"nvTiming\":");
}
#endif
