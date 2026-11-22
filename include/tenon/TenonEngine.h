/*
 * Tenon Engine public C ABI.
 *
 * The engine is a library: a C or C++ application owns the lifetime of the
 * engine, windows and renderers through the opaque handles below. No C++
 * type, STL container or exception crosses this boundary.
 *
 * Threading: every function must be called from the thread that created the
 * engine. The engine is not thread-safe.
 *
 * Ownership: strings in descriptor structures are copied during the call.
 * Handles are owned by the caller and released with the matching destroy
 * function. Destroy renderers before their window.
 */
#ifndef TENON_TENON_H
#define TENON_TENON_H

#include <stddef.h>
#include <stdint.h>
#include "tenon/TenonApi.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct TenonEngineDesc {
    uint32_t struct_size;
    const char* application_name;
    uint32_t application_version;
    uint32_t api_version;
    int enable_validation;
} TenonEngineDesc;

typedef struct TenonWindowDesc {
    uint32_t struct_size;
    const char* title;
    int width;
    int height;
    int resizable;
    int high_dpi;
} TenonWindowDesc;

typedef struct TenonRendererDesc {
    uint32_t struct_size;
    int vsync;
} TenonRendererDesc;

typedef struct TenonVulkanInfo {
    uint32_t struct_size;
    uint32_t api_version;
    uint32_t driver_version;
    uint32_t vendor_id;
    uint32_t device_id;
    uint32_t queue_family;
    uint32_t swapchain_format;
    uint32_t swapchain_color_space;
    uint32_t image_count;
    uint32_t width;
    uint32_t height;
    char device_name[TENON_DEVICE_NAME_SIZE];
} TenonVulkanInfo;

/* Raw handles for advanced users. Cast through the matching Vulkan types.
 * `surface` is uint64_t because VkSurfaceKHR is a non-dispatchable handle. */
typedef struct TenonVulkanHandles {
    uint32_t struct_size;
    void* instance;
    void* physical_device;
    void* device;
    void* graphics_queue;
    uint64_t surface;
    uint32_t graphics_queue_family;
} TenonVulkanHandles;

typedef enum TenonEventType {
    TENON_EVENT_NONE = 0,
    TENON_EVENT_QUIT = 1,
    TENON_EVENT_WINDOW_CLOSE = 2,
    TENON_EVENT_WINDOW_RESIZED = 3,
    TENON_EVENT_KEY_DOWN = 4,
    TENON_EVENT_KEY_UP = 5,
    TENON_EVENT_MOUSE_MOVE = 6,
    TENON_EVENT_MOUSE_BUTTON_DOWN = 7,
    TENON_EVENT_MOUSE_BUTTON_UP = 8,
    TENON_EVENT_WINDOW_FOCUS_GAINED = 9,
    TENON_EVENT_WINDOW_FOCUS_LOST = 10
} TenonEventType;

/* Stable application keys. The numeric values are part of the C ABI and are
 * deliberately independent from SDL or native platform key codes. */
typedef enum TenonKey {
    TENON_KEY_UNKNOWN = 0,
    TENON_KEY_ESCAPE = 1,
    TENON_KEY_SPACE = 2,
    TENON_KEY_W = 3,
    TENON_KEY_A = 4,
    TENON_KEY_S = 5,
    TENON_KEY_D = 6,
    TENON_KEY_E = 7,
    TENON_KEY_Q = 8,
    TENON_KEY_R = 9,
    TENON_KEY_F = 10,
    TENON_KEY_LEFT = 11,
    TENON_KEY_RIGHT = 12,
    TENON_KEY_UP = 13,
    TENON_KEY_DOWN = 14,
    TENON_KEY_LEFT_SHIFT = 15,
    TENON_KEY_LEFT_CONTROL = 16,
    TENON_KEY_TAB = 17,
    TENON_KEY_ENTER = 18,
    TENON_KEY_DIGIT_1 = 19,
    TENON_KEY_DIGIT_2 = 20,
    TENON_KEY_DIGIT_3 = 21,
    TENON_KEY_DIGIT_4 = 22
} TenonKey;

typedef enum TenonMouseButton {
    TENON_MOUSE_BUTTON_LEFT = 1,
    TENON_MOUSE_BUTTON_MIDDLE = 2,
    TENON_MOUSE_BUTTON_RIGHT = 3
} TenonMouseButton;

typedef struct TenonEvent {
    uint32_t struct_size;
    TenonEventType type;
    TenonWindow* window;
    int width;
    int height;
    TenonKey key;
    TenonMouseButton button;
    int pressed;
    float mouse_x;
    float mouse_y;
    float mouse_delta_x;
    float mouse_delta_y;
    uint32_t modifiers; /* 1 shift, 2 control, 4 alt, 8 super. */
} TenonEvent;

TENON_API uint32_t tenon_api_version(void);
TENON_API const char* tenon_version_string(void);
TENON_API const char* tenon_result_string(TenonResult result);
TENON_API const char* tenon_last_error(void);

TENON_API TenonEngine* tenon_engine_create(const TenonEngineDesc* desc);
TENON_API void tenon_engine_destroy(TenonEngine* engine);
TENON_API TenonResult tenon_engine_initialize(TenonEngine* engine);
TENON_API void tenon_engine_shutdown(TenonEngine* engine);
TENON_API TenonResult tenon_engine_poll_event(TenonEngine* engine,
                                             TenonEvent* out_event);
TENON_API int tenon_engine_should_close(const TenonEngine* engine);

TENON_API TenonWindow* tenon_window_create(TenonEngine* engine,
                                          const TenonWindowDesc* desc);
TENON_API void tenon_window_destroy(TenonWindow* window);
TENON_API int tenon_window_should_close(const TenonWindow* window);
TENON_API void tenon_window_request_close(TenonWindow* window);
TENON_API void tenon_window_get_size(const TenonWindow* window, int* width,
                                     int* height);
TENON_API void tenon_window_set_title(TenonWindow* window,
                                     const char* title);
TENON_API void tenon_window_set_relative_mouse(TenonWindow* window,
                                              int enabled);
TENON_API void tenon_window_set_size(TenonWindow* window, int width,
                                     int height);
TENON_API int tenon_window_has_focus(const TenonWindow* window);

TENON_API TenonRenderer* tenon_renderer_create(TenonEngine* engine,
                                               TenonWindow* window,
                                               const TenonRendererDesc* desc);
TENON_API void tenon_renderer_destroy(TenonRenderer* renderer);
TENON_API TenonResult tenon_renderer_begin_frame(TenonRenderer* renderer);
TENON_API TenonResult tenon_renderer_end_frame(TenonRenderer* renderer);
TENON_API TenonResult tenon_renderer_wait_idle(TenonRenderer* renderer);
TENON_API TenonResult tenon_renderer_recreate_swapchain(
    TenonRenderer* renderer);
TENON_API void tenon_renderer_set_clear_color(TenonRenderer* renderer,
                                              float r, float g, float b,
                                              float a);
TENON_API TenonResult tenon_renderer_get_info(const TenonRenderer* renderer,
                                              TenonVulkanInfo* out_info);
TENON_API TenonResult tenon_renderer_get_handles(
    const TenonRenderer* renderer, TenonVulkanHandles* out_handles);

#ifdef __cplusplus
}
#endif

#include "tenon/render/Render.h"

#endif /* TENON_TENON_H */
