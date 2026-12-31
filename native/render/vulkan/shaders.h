#ifndef TENON_VULKAN_SHADERS_H
#define TENON_VULKAN_SHADERS_H
#include <stddef.h>
#include <stdint.h>

/** Defined by cmake/Shader.S.in in the native library. */
#define TENON_SPIRV(stage)                                                                         \
    extern const uint32_t tenon_spv_##stage[];                                                     \
    extern const size_t tenon_spv_##stage##_size

TENON_SPIRV(path_comp);
TENON_SPIRV(path_rgen);
TENON_SPIRV(path_rmiss);
TENON_SPIRV(path_rchit);
TENON_SPIRV(path_rahit);
TENON_SPIRV(denoise_comp);
TENON_SPIRV(display_comp);
TENON_SPIRV(layers_comp);
#undef TENON_SPIRV
#endif
