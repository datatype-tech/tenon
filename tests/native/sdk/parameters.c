#include "contract.h"

typedef struct {
    const char* name;
    double numeric;
    void* address;
} Entry;

struct NVSDK_NGX_Parameter {
    Entry fields[256];
    size_t used;
};

static Entry* field(NVSDK_NGX_Parameter* p, const char* name) {
    for (size_t i = 0; i < p->used; ++i)
        if (!strcmp(p->fields[i].name, name))
            return &p->fields[i];
    CHECK(p->used < 256);
    Entry* e = &p->fields[p->used++];
    e->name = name;
    return e;
}

static const Entry* find(const NVSDK_NGX_Parameter* p, const char* name) {
    for (size_t i = 0; i < p->used; ++i)
        if (!strcmp(p->fields[i].name, name))
            return &p->fields[i];
    fprintf(stderr, "Missing SDK argument %s\n", name);
    exit(EXIT_FAILURE);
}

double number(const NVSDK_NGX_Parameter* input, const char* name) {
    return find(input, name)->numeric;
}

void* pointer(const NVSDK_NGX_Parameter* input, const char* name) {
    return find(input, name)->address;
}

void NVSDK_NGX_Parameter_SetF(NVSDK_NGX_Parameter* p, const char* name, float x) {
    field(p, name)->numeric = x;
}

void NVSDK_NGX_Parameter_SetI(NVSDK_NGX_Parameter* p, const char* name, int x) {
    field(p, name)->numeric = x;
}

void NVSDK_NGX_Parameter_SetUI(NVSDK_NGX_Parameter* p, const char* name, unsigned x) {
    field(p, name)->numeric = x;
}

void NVSDK_NGX_Parameter_SetULL(NVSDK_NGX_Parameter* p, const char* name, unsigned long long x) {
    field(p, name)->numeric = (double)x;
}

void NVSDK_NGX_Parameter_SetVoidPointer(NVSDK_NGX_Parameter* p, const char* name, void* x) {
    field(p, name)->address = x;
}

NVSDK_NGX_Result NVSDK_NGX_Parameter_GetUI(NVSDK_NGX_Parameter* p, const char* name, unsigned* x) {
    *x = (unsigned)number(p, name);
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Result NVSDK_NGX_Parameter_GetULL(NVSDK_NGX_Parameter* p, const char* name,
                                            unsigned long long* x) {
    *x = (unsigned long long)number(p, name);
    return NVSDK_NGX_Result_Success;
}

/** Use a different range for performance and quality to catch hard-coded render extents. */
static NVSDK_NGX_Result optimum(NVSDK_NGX_Parameter* p) {
    static const unsigned widths[] = {128, 112, 96, 64, OUT_W};
    static const unsigned heights[] = {72, 63, 54, 36, OUT_H};
    static const int values[] = {
        NVSDK_NGX_PerfQuality_Value_MaxQuality, NVSDK_NGX_PerfQuality_Value_Balanced,
        NVSDK_NGX_PerfQuality_Value_MaxPerf, NVSDK_NGX_PerfQuality_Value_UltraPerformance,
        NVSDK_NGX_PerfQuality_Value_DLAA};
    unsigned i = sample.mode - 1;
    CHECK(i < 5);
    CHECK(number(p, NVSDK_NGX_Parameter_Width) == OUT_W);
    CHECK(number(p, NVSDK_NGX_Parameter_Height) == OUT_H);
    CHECK(number(p, NVSDK_NGX_Parameter_PerfQualityValue) == values[i]);
    if (sample.fail_optimum)
        return NVSDK_NGX_Result_FAIL_InvalidParameter;
    field(p, NVSDK_NGX_Parameter_OutWidth)->numeric = widths[i];
    field(p, NVSDK_NGX_Parameter_OutHeight)->numeric = heights[i];
    field(p, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Min_Render_Width)->numeric = 64;
    field(p, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Min_Render_Height)->numeric = 36;
    field(p, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Max_Render_Width)->numeric = OUT_W;
    field(p, NVSDK_NGX_Parameter_DLSS_Get_Dynamic_Max_Render_Height)->numeric = OUT_H;
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Result NVSDK_NGX_Parameter_GetVoidPointer(NVSDK_NGX_Parameter* p, const char* name,
                                                    void** result) {
    CHECK(p == sample.ngx.capabilities);
    if (!strcmp(name, sample.rr ? NVSDK_NGX_Parameter_DLSSDGetStatsCallback
                                : NVSDK_NGX_Parameter_DLSSGetStatsCallback))
        return NVSDK_NGX_Result_FAIL_OutOfDate;
#ifdef NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback
    if (!strcmp(name, NVSDK_NGX_DLSSG_Parameter_EstimateVRAMCallback))
        return NVSDK_NGX_Result_FAIL_OutOfDate;
#endif
    CHECK(!strcmp(name, sample.rr ? NVSDK_NGX_Parameter_DLSSDOptimalSettingsCallback
                                  : NVSDK_NGX_Parameter_DLSSOptimalSettingsCallback));
    PFN_NVSDK_NGX_DLSS_GetOptimalSettingsCallback callback = optimum;
    memcpy(result, &callback, sizeof(callback));
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Parameter* capabilities(void) {
    static NVSDK_NGX_Parameter caps;
    caps.used = 0;
    field(&caps, NVSDK_NGX_DLSSG_Parameter_MultiFrameCountMax)->numeric = sample.limit;
    return &caps;
}

NVSDK_NGX_Result NVSDK_NGX_VULKAN_AllocateParameters(NVSDK_NGX_Parameter** p) {
    *p = calloc(1, sizeof(**p));
    CHECK(*p);
    ++sample.parameters;
    return NVSDK_NGX_Result_Success;
}

NVSDK_NGX_Result NVSDK_NGX_VULKAN_DestroyParameters(NVSDK_NGX_Parameter* p) {
    CHECK(p && sample.parameters && p != sample.ngx.capabilities);
    --sample.parameters;
    free(p);
    return NVSDK_NGX_Result_Success;
}
