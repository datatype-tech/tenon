#ifndef TENON_NGX_GENERATION_H
#define TENON_NGX_GENERATION_H
#include "live.h"
#include <nvsdk_ngx_vk.h>
#ifdef __cplusplus
extern "C" {
#endif
uint32_t live_generation_support(NVSDK_NGX_Parameter* capabilities);
uint32_t live_generation_limit(void);
uint32_t live_generation_open(const LiveSettings* settings, VkCommandBuffer cmd);
uint32_t live_generate(const LiveFrame* frame, const LiveInterpolation* images);
void live_generation_close(void);
#ifdef __cplusplus
}
#endif
#endif
