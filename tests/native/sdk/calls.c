#include "contract.h"

struct NVSDK_NGX_Handle {
    NVSDK_NGX_Feature id;
    const NVSDK_NGX_Parameter* parameters;
};

static NVSDK_NGX_Result create(NVSDK_NGX_Feature id, const NVSDK_NGX_Parameter* p,
                               NVSDK_NGX_Handle** out) {
    check_create(id, p);
    if (sample.fail_create && (id == NVSDK_NGX_Feature_FrameGeneration || !sample.factor))
        return NVSDK_NGX_Result_FAIL_InvalidParameter;
    *out = malloc(sizeof(**out));
    CHECK(*out);
    **out = (NVSDK_NGX_Handle){id, p};
    ++sample.handles;
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Result NVSDK_NGX_VULKAN_CreateFeature1(VkDevice d, VkCommandBuffer cmd,
                                                 NVSDK_NGX_Feature id, NVSDK_NGX_Parameter* p,
                                                 NVSDK_NGX_Handle** out) {
    CHECK(d == sample.gpu.d.device && cmd == sample.gpu.cmd);
    CHECK(id != NVSDK_NGX_Feature_FrameGeneration);
    return create(id, p, out);
}

NVSDK_NGX_Result NVSDK_NGX_VULKAN_CreateFeature(VkCommandBuffer cmd, NVSDK_NGX_Feature id,
                                                NVSDK_NGX_Parameter* p, NVSDK_NGX_Handle** out) {
    CHECK(cmd == sample.gpu.cmd && id == NVSDK_NGX_Feature_FrameGeneration);
    return create(id, p, out);
}

NVSDK_NGX_Result NVSDK_NGX_VULKAN_ReleaseFeature(NVSDK_NGX_Handle* h) {
    CHECK(h && sample.handles);
    --sample.handles;
    free(h);
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Result NVSDK_NGX_VULKAN_EvaluateFeature_C(VkCommandBuffer cmd, const NVSDK_NGX_Handle* h,
                                                     const NVSDK_NGX_Parameter* p,
                                                     PFN_NVSDK_NGX_ProgressCallback_C callback) {
    CHECK(cmd == sample.gpu.cmd && h->parameters == p && !callback);
    check_evaluate(h->id, p);
    return sample.fail_evaluate ? NVSDK_NGX_Result_FAIL_InvalidParameter : NVSDK_NGX_Result_Success;
}
