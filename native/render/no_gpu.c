#include "../api.h"
#include "scene.h"
#include "preview.h"

bool gpu_suspend(Gpu* gpu) {
    (void)gpu;
    return false;
}

/** CPU-only package: no Vulkan headers, loader or shader tools required. */
int32_t tenon_vk_version(void) {
    return 0;
}
int32_t tenon_vk_device_count(void) {
    return 0;
}
int32_t tenon_vk_list_devices(void) {
    return 0;
}
int32_t tenon_vk_vendor(int32_t index) {
    (void)index;
    return -1;
}
int32_t tenon_vk_device_type(int32_t index) {
    (void)index;
    return -1;
}
int32_t tenon_vk_ray_tracing(int32_t index) {
    (void)index;
    return 0;
}

Gpu* gpu_create(int index, bool require_gpu, bool compute, unsigned dlss, int* status) {
    (void)index;
    (void)require_gpu;
    (void)compute;
    (void)dlss;
    *status = 0;
    return NULL;
}

bool gpu_render(Gpu* gpu, Frame* frame, int denoise) {
    (void)gpu;
    (void)frame;
    (void)denoise;
    return false;
}

void gpu_pressure(Gpu* gpu, Frame* frame) {
    (void)gpu;
    (void)frame;
}
void gpu_destroy(Gpu* gpu) {
    (void)gpu;
}

int64_t gpu_property(const Gpu* gpu, int field) {
    (void)gpu;
    (void)field;
    return -1;
}
