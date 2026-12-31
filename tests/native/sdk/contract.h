#ifndef TENON_TEST_SDK_CONTRACT_H
#define TENON_TEST_SDK_CONTRACT_H
#include "render/vulkan/ngx.h"
#include "render/vulkan/present.h"
#include "render/vulkan/display.h"
#include "render.h"
#include "dlss.h"
#include <math.h>
#include <stdlib.h>
#include <string.h>

/** This executable links the application's SDK callers and the real header helpers.
 * The terminal API functions only record arguments. It cannot qualify an NVIDIA device. */
#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%s:%d: %s\n", __FILE__, __LINE__, #expr);                             \
            exit(EXIT_FAILURE);                                                                    \
        }                                                                                          \
    } while (0)

enum { OUT_W = 192, OUT_H = 108 };

typedef struct {
    Frame frame;
    ToneMap display;
    bool layered, sampling;
    Gpu gpu;
    Ngx ngx;
    bool rr, adaptive, reset, fail_create, fail_evaluate, fail_optimum, surface, ui;
    unsigned mode, factor, limit, calls, presents, real, frame_id;
    unsigned parameters, handles, surfaces, starts, stops, saves, captures;
    uint64_t now;
} Scenario;

extern Scenario sample;
NVSDK_NGX_Parameter* capabilities(void);
double number(const NVSDK_NGX_Parameter* input, const char* name);
void* pointer(const NVSDK_NGX_Parameter* input, const char* name);
void check_create(NVSDK_NGX_Feature id, const NVSDK_NGX_Parameter* input);
void check_evaluate(NVSDK_NGX_Feature id, const NVSDK_NGX_Parameter* input);
#endif
