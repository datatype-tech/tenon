/** Verify the optional counters against SDK callback signatures with no GPU or runtime. */
#define VK_NO_PROTOTYPES
#include "render/ngx/memory.h"

#define REQUIRE(expr)                                                                              \
    do {                                                                                           \
        if (!(expr))                                                                               \
            return __LINE__;                                                                       \
    } while (0)
#define FAILED NVSDK_NGX_Result_FAIL_InvalidParameter
#define OK NVSDK_NGX_Result_Success

struct NVSDK_NGX_Parameter {
    int rr, unavailable, missing, read_error, call_error, calls, reads;
    unsigned long long bytes;
};

static NVSDK_NGX_Result NVSDK_CONV usage(NVSDK_NGX_Parameter* p) {
    p->calls++;
    return p->call_error ? FAILED : OK;
}

NVSDK_NGX_Result NVSDK_CONV NVSDK_NGX_Parameter_GetULL(NVSDK_NGX_Parameter* p, const char* key,
                                                       unsigned long long* bytes) {
    p->reads++;
    if (strcmp(key, NVSDK_NGX_Parameter_SizeInBytes) || p->read_error)
        return FAILED;
    *bytes = p->bytes;
    return OK;
}

#ifdef NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback
static bool ui;
static NVSDK_NGX_Result NVSDK_CONV estimate(uint32_t w, uint32_t h, uint32_t ow, uint32_t oh,
                                            uint32_t color, uint32_t motion, uint32_t depth,
                                            uint32_t base, uint32_t alpha, size_t* out) {
    if (w != 1280 || h != 720 || ow != 1920 || oh != 1080 || color != VK_FORMAT_R8G8B8A8_UNORM ||
        motion != VK_FORMAT_R32G32_SFLOAT || depth != VK_FORMAT_R32_SFLOAT || base != color ||
        alpha != (ui ? VK_FORMAT_R8_UNORM : VK_FORMAT_UNDEFINED))
        return FAILED;
    *out = 123456789;
    return OK;
}
#endif

NVSDK_NGX_Result NVSDK_CONV NVSDK_NGX_Parameter_GetVoidPointer(NVSDK_NGX_Parameter* p,
                                                               const char* key, void** out) {
    if (p->unavailable)
        return FAILED;
    *out = NULL;
    if (p->missing)
        return OK;
#ifdef NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback
    if (!strcmp(key, NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback)) {
        PFN_NVSDK_NGX_DLSSG_EstimateVRAMCallback cb = estimate;
        memcpy(out, &cb, sizeof(cb));
        return OK;
    }
#endif
    const char* want = p->rr ? NVSDK_NGX_Parameter_DLSSDGetStatsCallback
                             : NVSDK_NGX_Parameter_DLSSGetStatsCallback;
    if (strcmp(key, want))
        return FAILED;
    PFN_NVSDK_NGX_DLSS_GetStatsCallback cb = usage;
    memcpy(out, &cb, sizeof(cb));
    return OK;
}

int main(void) {
    NVSDK_NGX_Parameter p = {0};
    TenonNgxMemory info = tenon_ngx_usage(&p, false);
    REQUIRE(info.result == OK && info.bytes == 0);
    p.rr = 1;
    p.bytes = 8589934609ULL;
    info = tenon_ngx_usage(&p, true);
    REQUIRE(info.result == OK && info.bytes == p.bytes);
    p.read_error = 1;
    REQUIRE(tenon_ngx_usage(&p, true).result == FAILED);
    p.call_error = 1;
    REQUIRE(tenon_ngx_usage(&p, true).result == FAILED);
    p.missing = 1;
    REQUIRE(tenon_ngx_usage(&p, true).result == NVSDK_NGX_Result_FAIL_OutOfDate);
    p.unavailable = 1;
    REQUIRE(tenon_ngx_usage(&p, true).result == FAILED);
    REQUIRE(p.calls == 4 && p.reads == 3);
    REQUIRE(NVSDK_NGX_FAILED(tenon_ngx_estimate(&p, 1, 2, 3, 4, false).result));
#ifdef NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback
    p.unavailable = 0;
    REQUIRE(tenon_ngx_estimate(&p, 1, 2, 3, 4, false).result == NVSDK_NGX_Result_FAIL_OutOfDate);
    p.missing = 0;
    for (int enabled = 0; enabled < 2; enabled++) {
        ui = enabled != 0;
        info = tenon_ngx_estimate(&p, 1280, 720, 1920, 1080, ui);
        REQUIRE(info.result == OK && info.bytes == 123456789);
        REQUIRE(tenon_ngx_estimate(&p, 1920, 1080, 1280, 720, ui).result == FAILED);
    }
#endif
    puts("NGX memory callbacks verified against the headers only");
    return 0;
}
