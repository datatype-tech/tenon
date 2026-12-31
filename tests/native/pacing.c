#include "render/vulkan/pacing.h"
#undef NDEBUG
#include <assert.h>
#include <string.h>

static VkPresentIdKHR nv = {.sType = VK_STRUCTURE_TYPE_PRESENT_ID_KHR};
static VkSwapchainKHR chain = (VkSwapchainKHR)(uintptr_t)1;
static uint64_t stamp;
static unsigned next, pass;
static VkResult response;

/** Queue fixture with a deterministic CPU clock and an independent NVIDIA present ID. */
static uint64_t now(void) {
    return stamp += 27;
}

static VKAPI_ATTR VkResult VKAPI_CALL submit(VkQueue queue, const VkPresentInfoKHR* info) {
    assert(!queue && info->swapchainCount == 1);
    if (!next)
        assert(info->pNext == &nv);
    else {
        const VkPresentTimesInfoGOOGLE* batch = info->pNext;
        assert(batch && batch->pNext == &nv && batch->swapchainCount == 1);
        assert(batch->sType == VK_STRUCTURE_TYPE_PRESENT_TIMES_INFO_GOOGLE);
        assert(batch->pTimes->presentID == next++);
        assert(!batch->pTimes->desiredPresentTime);
    }
    return response;
}

/** The driver can return nothing, earlier IDs in reverse order, or an error. */
static VKAPI_ATTR VkResult VKAPI_CALL query(VkDevice device, VkSwapchainKHR swap, uint32_t* n,
                                            VkPastPresentationTimingGOOGLE* data) {
    assert(!device && swap == chain && *n > 2 && *n <= PACING_LIMIT);
    *n = 0;
    switch (++pass) {
    case 1:
        return VK_SUCCESS;
    case 2:
        *n = 3;
        data[0] = (VkPastPresentationTimingGOOGLE){2, 0, 50500199, 49700550, 523776};
        data[1] = (VkPastPresentationTimingGOOGLE){1, 0, 33700300, 31400300, 3199};
        data[2] = (VkPastPresentationTimingGOOGLE){3, 0, 0, 0, 0};
        return VK_INCOMPLETE;
    case 3:
        return VK_ERROR_SURFACE_LOST_KHR;
    default:
        *n = PACING_LIMIT + 1;
        return VK_SUCCESS;
    }
}

static void readback(FILE* out, char* data, size_t capacity) {
    rewind(out);
    size_t len = fread(data, 1, capacity - 1, out);
    assert(len > 0 && len < capacity - 1);
    data[len] = 0;
}

int main(void) {
    Pacing p = {.query = query, .frame = 12, .swap = 6};
    VkPresentInfoKHR info = {
        .sType = VK_STRUCTURE_TYPE_PRESENT_INFO_KHR, .pNext = &nv, .swapchainCount = 1};
    FILE* out = tmpfile();
    assert(out);
    pacing_skip(&p, PRESENT_REAL, VK_TIMEOUT);
    assert(!pacing_present(&p, submit, NULL, &info, PRESENT_REAL, now));
    pacing_report(&p, NULL, chain, out);
    assert(!pass && !stamp && !p.size && !ftell(out));
    p.active = true;
    next = 1;
    assert(!pacing_present(&p, submit, NULL, &info, PRESENT_GENERATED, now));
    response = VK_SUBOPTIMAL_KHR;
    assert(pacing_present(&p, submit, NULL, &info, PRESENT_REAL, now) == response);
    assert(info.pNext == &nv && stamp == 108);
    pacing_report(&p, NULL, chain, out);
    assert(!p.size && !p.screens && pass == 1);
    pacing_collect(&p, NULL, chain);
    ++p.swap;
    pacing_skip(&p, PRESENT_REAL, VK_TIMEOUT);
    pacing_skip(&p, PRESENT_GENERATED, VK_ERROR_OUT_OF_DATE_KHR);
    pacing_report(&p, NULL, chain, out);
    pacing_report(&p, NULL, chain, out);
    char data[16000];
    readback(out, data, sizeof(data));
    assert(strstr(data, "\"kind\":\"generated\",\"result\":\"ok\",\"startUs\":27,\"callUs\":27"));
    assert(strstr(data, "\"kind\":\"real\",\"result\":\"suboptimal\",\"startUs\":81"));
    assert(strstr(data,
                  "\"id\":2,\"swap\":6,\"actualUs\":50500,\"earliestUs\":49700,\"marginUs\":523"));
    assert(strstr(data, "\"id\":1,\"swap\":6,\"actualUs\":33700"));
    assert(!strstr(data, "\"actualUs\":0"));
    assert(strstr(data, "\"swap\":7,\"frame\":12,\"kind\":\"real\",\"result\":\"timeout\"}"));
    assert(strstr(data, "\"result\":\"skipped\"}"));
    assert(pass == 4 && strstr(data, "\"errors\":1,\"presents\":[]"));
    fclose(out);

    out = tmpfile();
    assert(out);
    p.query = NULL;
    p.serial = UINT32_MAX;
    next = 0;
    for (unsigned i = 0; i < PACING_LIMIT + 5; ++i)
        pacing_skip(&p, PRESENT_REDRAW, VK_TIMEOUT);
    response = VK_ERROR_OUT_OF_DATE_KHR;
    assert(pacing_present(&p, submit, NULL, &info, PRESENT_REAL, now) == response);
    assert(p.size == PACING_LIMIT && p.lost == 6 && p.serial == PACING_LIMIT + 6);
    pacing_report(&p, NULL, chain, out);
    long size = ftell(out);
    pacing_report(&p, NULL, chain, out);
    assert(size == ftell(out) && !p.lost && !p.size && pass == 4);
    readback(out, data, sizeof(data));
    assert(strstr(data, "\"source\":\"queue\",\"lost\":6"));
    assert(strstr(data, "\"presents\":[{\"id\":7"));
    assert(strstr(data, "\"kind\":\"real\",\"result\":\"stale\""));
    fclose(out);
    return 0;
}
