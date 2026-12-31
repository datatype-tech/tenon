#include "pacing.h"
#include <inttypes.h>

/** Paused applications may redraw indefinitely between trace events. Keep the latest slots. */
static PresentEvent* reserve(Pacing* p, PresentKind kind) {
    if (p->size == PACING_LIMIT) {
        ++p->lost;
        p->first = (p->first + 1) % PACING_LIMIT;
        --p->size;
    }
    if (!++p->serial)
        ++p->serial;
    unsigned at = (p->first + p->size++) % PACING_LIMIT;
    p->queued[at] =
        (PresentEvent){.id = p->serial, .swap = p->swap, .frame = p->frame, .kind = kind};
    return &p->queued[at];
}

void pacing_skip(Pacing* p, PresentKind kind, VkResult status) {
    if (p->active)
        reserve(p, kind)->result = status;
}

VkResult pacing_present(Pacing* p, PFN_vkQueuePresentKHR submit, VkQueue queue,
                        const VkPresentInfoKHR* info, PresentKind kind, PacingClock clock) {
    if (!p->active)
        return submit(queue, info);
    PresentEvent* e = reserve(p, kind);
    VkPresentInfoKHR request = *info;
    VkPresentTimeGOOGLE time = {.presentID = e->id, .desiredPresentTime = 0};
    VkPresentTimesInfoGOOGLE batch = {.sType = VK_STRUCTURE_TYPE_PRESENT_TIMES_INFO_GOOGLE,
                                      .pNext = info->pNext,
                                      .swapchainCount = 1,
                                      .pTimes = &time};
    if (p->query && info->swapchainCount == 1)
        request.pNext = &batch;
    e->submitted = true;
    e->start_us = clock();
    e->result = submit(queue, &request);
    uint64_t end = clock();
    e->call_us = end >= e->start_us ? end - e->start_us : 0;
    return e->result;
}

void pacing_collect(Pacing* p, VkDevice device, VkSwapchainKHR swap) {
    if (!p->active || !p->query || !swap || p->screens == PACING_LIMIT)
        return;
    VkPastPresentationTimingGOOGLE reports[PACING_LIMIT];
    uint32_t count = PACING_LIMIT - p->screens;
    VkResult result = p->query(device, swap, &count, reports);
    if ((result != VK_SUCCESS && result != VK_INCOMPLETE) || count > PACING_LIMIT - p->screens) {
        ++p->errors;
        return;
    }
    for (uint32_t i = 0; i < count; ++i) {
        const VkPastPresentationTimingGOOGLE* r = &reports[i];
        if (r->presentID && r->actualPresentTime)
            p->displayed[p->screens++] =
                (ScreenEvent){r->presentID, p->swap, r->actualPresentTime / 1000,
                              r->earliestPresentTime / 1000, r->presentMargin / 1000};
    }
}

static void slot(FILE* out, const PresentEvent* e) {
    const char* label = e->kind == PRESENT_REAL     ? "real"
                        : e->kind == PRESENT_REDRAW ? "redraw"
                                                    : "generated";
    const char* result = !e->submitted ? (e->result == VK_TIMEOUT ? "timeout" : "skipped")
                         : e->result == VK_SUCCESS               ? "ok"
                         : e->result == VK_SUBOPTIMAL_KHR        ? "suboptimal"
                         : e->result == VK_ERROR_OUT_OF_DATE_KHR ? "stale"
                                                                 : "error";
    fprintf(out, "{\"id\":%u,\"swap\":%u,\"frame\":%u,\"kind\":\"%s\",\"result\":\"%s\"", e->id,
            e->swap, e->frame, label, result);
    if (e->submitted)
        fprintf(out, ",\"startUs\":%" PRIu64 ",\"callUs\":%" PRIu64, e->start_us, e->call_us);
    fputc('}', out);
}

void pacing_report(Pacing* p, VkDevice device, VkSwapchainKHR swap, FILE* out) {
    if (!p->active)
        return;
    pacing_collect(p, device, swap);
    if (!p->size && !p->screens && !p->errors)
        return;
    fprintf(out, ",\"pacing\":{\"source\":\"%s\",\"lost\":%u,\"errors\":%u,\"presents\":[",
            p->query ? "google" : "queue", p->lost, p->errors);
    for (unsigned i = 0; i < p->size; ++i) {
        if (i)
            fputc(',', out);
        slot(out, &p->queued[(p->first + i) % PACING_LIMIT]);
    }
    fputs("],\"display\":[", out);
    for (unsigned i = 0; i < p->screens; ++i) {
        const ScreenEvent* e = &p->displayed[i];
        fprintf(out,
                "%s{\"id\":%u,\"swap\":%u,\"actualUs\":%" PRIu64 ",\"earliestUs\":%" PRIu64
                ",\"marginUs\":%" PRIu64 "}",
                i ? "," : "", e->id, e->swap, e->actual_us, e->earliest_us, e->margin_us);
    }
    fputs("]}", out);
    p->first = p->size = p->screens = p->lost = p->errors = 0;
}
