#ifndef TENON_VULKAN_PACING_H
#define TENON_VULKAN_PACING_H
#include <stdbool.h>
#include <stdio.h>
#include <vulkan/vulkan_core.h>

/** One real engine frame may present several images, each with its own timing ID. */
typedef enum { PRESENT_REAL, PRESENT_GENERATED, PRESENT_REDRAW } PresentKind;
typedef uint64_t (*PacingClock)(void);
enum { PACING_LIMIT = 64 };

typedef struct {
    unsigned id, swap, frame;
    PresentKind kind;
    VkResult result;
    bool submitted;
    uint64_t start_us, call_us;
} PresentEvent;

typedef struct {
    unsigned id, swap;
    uint64_t actual_us, earliest_us, margin_us;
} ScreenEvent;

typedef struct {
    PFN_vkGetPastPresentationTimingGOOGLE query;
    PresentEvent queued[PACING_LIMIT];
    ScreenEvent displayed[PACING_LIMIT];
    unsigned first, size, screens, lost, errors;
    unsigned serial, swap, frame;
    bool active;
} Pacing;

/** Preserve the original queue call when tracing is disabled. The clock returns monotonic µs. */
VkResult pacing_present(Pacing* p, PFN_vkQueuePresentKHR submit, VkQueue queue,
                        const VkPresentInfoKHR* info, PresentKind kind, PacingClock clock);

/** Record a skipped slot without inventing a queue call or a display time. */
void pacing_skip(Pacing* p, PresentKind kind, VkResult status);

/** Collect asynchronous display reports before a swapchain is retired. */
void pacing_collect(Pacing* p, VkDevice device, VkSwapchainKHR swap);

/** Emit the pending records and free their slots. Never wait for display completion. */
void pacing_report(Pacing* p, VkDevice device, VkSwapchainKHR swap, FILE* out);
#endif
