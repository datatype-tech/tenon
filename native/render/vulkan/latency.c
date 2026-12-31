#include "present_internal.h"
#include "timing.h"
#include <inttypes.h>
#include <stdlib.h>

bool latency_init(Presentation* p) {
    Device* d = &p->gpu->d;
    if (!d->latency)
        return true;
    Latency* t = &p->timing;
    VkDevice dev = d->device;
    t->mode = (PFN_vkSetLatencySleepModeNV)vkGetDeviceProcAddr(dev, "vkSetLatencySleepModeNV");
    t->sleep = (PFN_vkLatencySleepNV)vkGetDeviceProcAddr(dev, "vkLatencySleepNV");
    t->mark = (PFN_vkSetLatencyMarkerNV)vkGetDeviceProcAddr(dev, "vkSetLatencyMarkerNV");
    t->query = (PFN_vkGetLatencyTimingsNV)vkGetDeviceProcAddr(dev, "vkGetLatencyTimingsNV");
    VkSemaphoreTypeCreateInfo type = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
                                      .semaphoreType = VK_SEMAPHORE_TYPE_TIMELINE};
    VkSemaphoreCreateInfo info = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO, .pNext = &type};
    return t->mode && t->sleep && t->mark && VK_OK(vkCreateSemaphore(dev, &info, NULL, &t->clock));
}

bool latency_chain(Presentation* p) {
    const Device* d = &p->gpu->d;
    if (!d->latency)
        return true;
    VkLatencySleepModeInfoNV settings = {.sType = VK_STRUCTURE_TYPE_LATENCY_SLEEP_MODE_INFO_NV,
                                         .lowLatencyMode = VK_TRUE,
                                         .lowLatencyBoost = d->latency == 2};
    return VK_OK(p->timing.mode(d->device, p->swap.chain, &settings));
}

static void mark(Presentation* p, VkLatencyMarkerNV marker) {
    VkSetLatencyMarkerInfoNV info = {.sType = VK_STRUCTURE_TYPE_SET_LATENCY_MARKER_INFO_NV,
                                     .presentID = p->timing.frame,
                                     .marker = marker};
    p->timing.mark(p->gpu->d.device, p->swap.chain, &info);
}

/** The event loop may poll repeatedly between draws. Sleep once per new application frame. */
bool present_input(void) {
    Presentation* p = &display_window;
    Latency* t = &p->timing;
    if (!p->gpu || !t->clock || t->simulation || t->rendering || !p->swap.chain)
        return true;
    VkDevice device = p->gpu->d.device;
    VkLatencySleepInfoNV sleep = {.sType = VK_STRUCTURE_TYPE_LATENCY_SLEEP_INFO_NV,
                                  .signalSemaphore = t->clock,
                                  .value = ++t->frame};
    VkSemaphoreWaitInfo wait = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
                                .semaphoreCount = 1,
                                .pSemaphores = &t->clock,
                                .pValues = &t->frame};
    if (!VK_OK(t->sleep(device, p->swap.chain, &sleep)) ||
        !VK_OK(vkWaitSemaphores(device, &wait, 2000000000ULL)))
        return false;
    t->simulation = true;
    mark(p, VK_LATENCY_MARKER_SIMULATION_START_NV);
    mark(p, VK_LATENCY_MARKER_INPUT_SAMPLE_NV);
    return true;
}

void present_render(Gpu* g) {
    Presentation* p = &display_window;
    if (p->gpu != g || !p->timing.simulation)
        return;
    mark(p, VK_LATENCY_MARKER_SIMULATION_END_NV);
    p->timing.simulation = false;
    mark(p, VK_LATENCY_MARKER_RENDERSUBMIT_START_NV);
    p->timing.rendering = true;
}

void latency_attribute(Gpu* g, VkSubmitInfo* submit, VkLatencySubmissionPresentIdNV* id) {
    if (!g->d.latency_version || !present_enabled(g))
        return;
    Latency* t = &display_window.timing;
    timing_submit(g->d.latency_version, t->rendering ? t->frame : 0, submit, id);
}

void present_timings(Gpu* g, FILE* out, uint64_t* last, int frame) {
    if (!present_enabled(g))
        return;
    Latency* t = &display_window.timing;
    Pacing* p = &display_window.pacing;
    pacing_report(p, g->d.device, display_window.swap.chain, out);
    p->active = frame >= 0;
    if (p->active)
        p->frame = (unsigned)frame;
    if (p->active && t->rendering)
        fprintf(out, ",\"nvPresent\":%" PRIu64, t->frame);
    timing_reports(t->query, g->d.device, display_window.swap.chain, t->frame, last, out,
                   ",\"nvTiming\":");
}

void latency_present(Presentation* p, bool start) {
    if (!p->timing.rendering)
        return;
    if (start) {
        mark(p, VK_LATENCY_MARKER_RENDERSUBMIT_END_NV);
        mark(p, VK_LATENCY_MARKER_PRESENT_START_NV);
    } else {
        mark(p, VK_LATENCY_MARKER_PRESENT_END_NV);
        p->timing.rendering = false;
        if (getenv("TENON_NGX_TRACE")) {
            fprintf(stderr, "Tenon NV latency: presented frame=%" PRIu64 "\n", p->timing.frame);
            Latency* t = &p->timing;
            if (timing_reports(t->query, p->gpu->d.device, p->swap.chain, t->frame, &t->logged,
                               stderr, "Tenon NV timing: "))
                fputc('\n', stderr);
        }
    }
}
