#ifndef __wasm__
#include "desktop.h"
#include "gpu.h"
#include "monitor.h"
#include "neural.h"
#include "panel.h"
#ifdef TENON_COMPUTE
#include "../vk/display.h"
#endif

bool port_vulkan_window;
static bool opened;

bool port_display_open(const char* title) {
    if (!opened)
        opened = port_open_window(title);
    return opened;
}

void port_display_close(void) {
    port_compute_stop();
    if (opened)
        port_close_window();
    port_vulkan_window = opened = false;
}

/** A failed device has already released all Vulkan state. Win32 can reuse
 * the same HWND with GDI or a new swapchain. Destroying it would also signal
 * WM_DESTROY to the input loop. SDL needs a new surface for a different API.
 */
void port_display_retry(void) {
#ifdef _WIN32
    port_vulkan_window = false;
#else
    port_display_close();
#endif
}

bool port_presentation_strict(void) {
    return neural.presentation == 2 || neural.explicit_latency;
}

/** Open the window early when queue selection depends on its presentation
 * surface. An automatic request can retry the same renderer through SDL/GDI. */
bool port_gpu_window(const char* title, bool strict) {
    bool required = port_presentation_strict();
    port_vulkan_window =
        !headless && neural.presentation != 1 && (required || neural.active || neural.latency > 1);
    if (!port_vulkan_window)
        return port_compute_start(strict);
    if (port_display_open(title) && port_compute_start(true))
        return true;
    if (required) {
        fputs("Tenon: requested Vulkan presentation or Reflex unavailable\n", stderr);
        return false;
    }
    port_display_retry();
    fputs("Tenon: retrying without Vulkan presentation\n", stderr);
    return port_compute_start(strict);
}

bool port_before_input(void) {
#ifdef TENON_COMPUTE
    return !port_vulkan_window || display_input();
#else
    return true;
#endif
}

bool port_present(void) {
#ifdef TENON_COMPUTE
    if (port_vulkan_window)
        return display_pixels();
#endif
    return port_surface_show();
}

int port_player_start(const char* title) {
    port_defaults(config);
    if (!port_options())
        return -2;
    if (!port_surface(config[WIDTH], config[HEIGHT]))
        return 0;
    panel_restore();
    int ready = panel_start_renderer(title);
    if (ready == 1 && !port_times_open())
        ready = 0;
    if (ready != 1) {
        port_display_close();
        port_release();
        return ready;
    }
    if (config[ANTIALIAS] < 0)
        config[ANTIALIAS] = (limit || headless) ? 0 : config[EFFECTS] == 2 ? 2 : 1;
    port_video_defaults();
    if (!headless && !port_display_open(title)) {
        port_times_close(false);
        port_display_close();
        port_release();
        fputs("Tenon: cannot open the game window\n", stderr);
        return 0;
    }
    return 1;
}
#endif
