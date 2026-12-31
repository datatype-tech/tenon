/** Exercise SDK capability keys and missing driver fields without creating an RTX device. */
#define VK_NO_PROTOTYPES
#include "render/ngx/capabilities.h"
#include <string.h>

#define CHECK(x)                                                                                   \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "check failed at %d\n", __LINE__);                                     \
            exit(1);                                                                               \
        }                                                                                          \
    } while (0)

struct NVSDK_NGX_Parameter {
    int sr, rr, fg, update, partial;
    unsigned checked;
};

static NVSDK_NGX_Result available(NVSDK_NGX_Parameter* p, unsigned feature, int flag, int* value) {
    p->checked |= feature;
    if (flag < 0)
        return NVSDK_NGX_Result_FAIL_InvalidParameter;
    *value = flag;
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Result NVSDK_NGX_Parameter_GetI(NVSDK_NGX_Parameter* p, const char* name, int* value) {
    if (!strcmp(name, "SuperSampling.Available"))
        return available(p, 1, p->sr, value);
    if (!strcmp(name, "SuperSamplingDenoising.Available"))
        return available(p, 2, p->rr, value);
    if (!strcmp(name, "FrameGeneration.Available"))
        return available(p, 4, p->fg, value);
    if (!strcmp(name, "SuperSamplingDenoising.NeedsUpdatedDriver") && p->update >= 0)
        *value = p->update;
    else if (!strcmp(name, "SuperSamplingDenoising.FeatureInitResult"))
        *value = (int)NVSDK_NGX_Result_FAIL_OutOfDate;
    else
        return NVSDK_NGX_Result_FAIL_InvalidParameter;
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Result NVSDK_NGX_Parameter_GetUI(NVSDK_NGX_Parameter* p, const char* name,
                                           unsigned* value) {
    if (!strcmp(name, "SuperSamplingDenoising.MinDriverVersionMajor"))
        *value = 580;
    else if (!strcmp(name, "SuperSamplingDenoising.MinDriverVersionMinor") && !p->partial)
        *value = 7;
    else
        return NVSDK_NGX_Result_FAIL_InvalidParameter;
    return NVSDK_NGX_Result_Success;
}

int main(void) {
    NVSDK_NGX_Parameter p = {.sr = 1, .rr = 0, .fg = 1, .update = 1};
    CHECK(tenon_require_features(&p, 0, 0) == 0 && p.checked == 1);
    p.checked = 0;
    CHECK(tenon_require_features(&p, 1, 1) == NVSDK_NGX_Result_FAIL_OutOfDate);
    CHECK(p.checked == 6);
    TenonCapability rr = tenon_query_capability(&p, &tenon_rr);
    CHECK(!rr.available && rr.update == 1 && rr.major == 580 && rr.minor == 7);
    CHECK(!rr.query && rr.init == NVSDK_NGX_Result_FAIL_OutOfDate);
    p.partial = 1;
    p.update = -1;
    rr = tenon_query_capability(&p, &tenon_rr);
    CHECK(rr.update == -1 && !rr.major && !rr.minor);
    p.checked = 0;
    p.fg = 0;
    CHECK(tenon_require_features(&p, 0, 1) == NVSDK_NGX_Result_FAIL_FeatureNotSupported);
    CHECK(p.checked == 5);
    p.sr = -1;
    CHECK(tenon_require_features(&p, 0, 0) == NVSDK_NGX_Result_FAIL_InvalidParameter);
    CHECK(tenon_query_capability(&p, &tenon_sr).available == -1);
    CHECK(tenon_require_features(NULL, 0, 0) == NVSDK_NGX_Result_FAIL_InvalidParameter);
    return 0;
}
