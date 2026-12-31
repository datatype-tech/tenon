#ifndef TENON_PLATFORM_API_H
#define TENON_PLATFORM_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** SDL3 window and input, main thread only. No implicit startup on capture.
 * poll: 1 = active, 0 = quit, -1 = not open. button returns a mask of
 * held (1), pressed (2), released (4) for key (0), mouse (1), pad (2).
 * axis: mouse position, delta and wheel (x,y each), or SDL gamepad axis. */
int32_t tenon_platform_open(int32_t width, int32_t height, const char* title);
/** Create the window before opening its Vulkan frame. Latency modes are off, on, boost and auto. */
int32_t tenon_platform_vulkan(int32_t width, int32_t height, const char* title, int32_t latency);
void tenon_platform_close(void);
/** Returns 2 if a CPU display must first be composed, 1 on success, 0 on failure. */
int32_t tenon_platform_present_device(int64_t frame, double exposure, int32_t tone);
int32_t tenon_platform_present(int64_t frame, int32_t channel, double exposure, int32_t tone,
                               int32_t verify);
/** Show a paused frame count in the caption. A negative count restores the title. */
void tenon_platform_hold(int64_t frames);
int32_t tenon_platform_poll(void);
int32_t tenon_platform_scancode(const char* name);
int32_t tenon_platform_button(int32_t device, int32_t code);
double tenon_platform_axis(int32_t device, int32_t code);
/** Last input family: keyboard, touch, mouse, PlayStation or other pad. */
int32_t tenon_platform_device(void);
/** Relative look gesture: enable (1), release and disable (0), or query (-1).
 * State bits 1 captured, 2 cancel old drag. Mouse axes 8/9 are frame motion
 * in short-side units, positive right/up. Double click to lock, Esc to leave. */
int32_t tenon_platform_look(int32_t mode);
/** Two unsigned 16-bit motor strengths, 1..1000 milliseconds. Zero stops. */
int32_t tenon_platform_rumble(int32_t low, int32_t high, int32_t milliseconds);
/** Unscaled image coordinates, negative outside. Axes 2 and 3 are the press origin. */
double tenon_platform_pointer(int32_t axis);
int32_t tenon_platform_base_byte(int32_t offset);
/** @return 1 for a regular file, 2 for a directory, 0 for other entries or -1 on error. */
int32_t tenon_platform_entry_kind(const char* path);
int32_t tenon_platform_resize(int32_t width, int32_t height);

/** Single main-thread text session. Mode 1 opens the IME, 2 repositions
 * it (normalized image space), and 0 closes it and discards pending events.
 * edit fetches an action. scalar reads its text until it returns zero. */
int32_t tenon_platform_writing(int32_t mode, double x, double y, double height);
int32_t tenon_platform_edit(void);
int32_t tenon_platform_scalar(void);
int32_t tenon_platform_mark(void);
int32_t tenon_platform_clipboard(int32_t copy, const char* selection);

#ifdef __cplusplus
}
#endif
#endif
