#ifndef TENON_NATIVE_API_H
#define TENON_NATIVE_API_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/** stb_image metadata. Invalid files yield zero. */
int32_t tenon_stb_width(const char* path);
int32_t tenon_stb_height(const char* path);
int32_t tenon_stb_channels(const char* path);
int32_t tenon_stb_is_hdr(const char* path);

/** SDL_InitFlags and SDL's native version encoding. */
int32_t tenon_sdl_version(void);
int32_t tenon_sdl_init(int32_t flags);
int64_t tenon_sdl_ticks_ns(void);
void tenon_sdl_quit(void);

/** One main-thread Steam Audio context. Gain is negative on failure. */
int32_t tenon_steam_audio_init(void);
double tenon_steam_audio_attenuation(double distance, double min_distance);
void tenon_steam_audio_release(void);

/** Vulkan 1.2+. Index follows vkEnumeratePhysicalDevices. Queries return -1
 * on failure. Ray tracing returns 0 for unsupported and 1 for supported,
 * including software implementations. Check device type separately. */
int32_t tenon_vk_version(void);
int32_t tenon_vk_device_count(void);
/** Print the enumerated adapters and their KHR RT probe results. Return the count. */
int32_t tenon_vk_list_devices(void);
int32_t tenon_vk_vendor(int32_t index);
int32_t tenon_vk_device_type(int32_t index);
int32_t tenon_vk_ray_tracing(int32_t index);

int32_t tenon_jolt_abi_ok(void);
double tenon_jolt_box_mass(double x, double y, double z, double density);

/** Face 0. Glyph 0 means missing, negative values indicate errors.
 * Width is the horizontal advance in pixels after UTF-8 shaping. */
int32_t tenon_font_glyph_index(const char* path, int32_t codepoint);
double tenon_font_text_width(const char* path, const char* text, int32_t pixels);

#ifdef __cplusplus
}
#endif
#endif
